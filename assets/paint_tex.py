"""Paints Blightwick's stylized material atlas: 32 tiles of 512 px, 8 x 4.
Writes tex/mat_c.jpg (colour) and tex/mat_a.png (alpha, grey) plus a preview sheet.
python3 paint_tex.py [out_dir] [only=name,name]
"""
import sys, os, math
import numpy as np, cv2
import cairocffi as cairo
sys.path.insert(0, os.path.dirname(__file__))
from paintkit import *

ATL = ['grass', 'dirt', 'cobble', 'stone', 'plaster', 'timber', 'planks', 'thatch', 'tiles', 'bark', 'hay', 'rock', 'white', 'leaves', 'pine', 'cloth',
       'blades', 'brick', 'slate', 'mud', 'metal', 'mossstone', 'litter', 'gravel', 'sand', 'flowers', 'fern', 'bushleaf', 'shingles', 'darkwood', 'linen', 'reeds',
       'canopy', 'needles', 'spare1', 'spare2', 'spare3', 'spare4', 'spare5', 'spare6']
TEX = {}


def reg(f):
    TEX[f.__name__.rstrip('_')] = f
    return f


def solid(rgb):
    return np.ones((S, S, 1)) * rgb


def finish(rgb):
    return np.dstack([np.clip(rgb, 0, 1), np.ones((S, S))])


# ---------- cairo helpers for cut-out foliage ----------
def surface():
    s = cairo.ImageSurface(cairo.FORMAT_ARGB32, S, S)
    return s, cairo.Context(s)


def to_rgba(s):
    a = np.frombuffer(s.get_data(), np.uint8).reshape(S, S, 4).astype(np.float64) / 255
    b, g, r, al = a[..., 0], a[..., 1], a[..., 2], a[..., 3]
    inv = np.where(al > 0, 1 / np.maximum(al, 1e-6), 0)
    rgb = np.stack([r * inv, g * inv, b * inv], -1)
    return rgb, al


def leaf_path(cx, x, y, ang, L, W, tip=0.5):
    """A pointed leaf from (x, y) along ang, length L, width W."""
    ca, sa = math.cos(ang), math.sin(ang)
    P = lambda u, v: (x + ca * u - sa * v, y + sa * u + ca * v)
    cx.move_to(*P(0, 0))
    cx.curve_to(*P(L * 0.25, W * 0.6), *P(L * 0.7, W * 0.55), *P(L, 0))
    cx.curve_to(*P(L * 0.7, -W * 0.55), *P(L * 0.25, -W * 0.6), *P(0, 0))
    cx.close_path()


def grad_fill(cx, x0, y0, x1, y1, c0, c1, a=1.0):
    g = cairo.LinearGradient(x0, y0, x1, y1)
    g.add_color_stop_rgba(0, *c0, a); g.add_color_stop_rgba(1, *c1, a)
    cx.set_source(g); cx.fill()


def shade_leaf(base, depth, lightness):
    """Leaf colour: deeper leaves darker and cooler; lit ones warmer."""
    c = base * (0.55 + 0.6 * lightness) * (0.75 + 0.25 * depth)
    c = c * np.array([1.0 + 0.08 * lightness, 1.0, 0.92 - 0.1 * lightness])
    return tuple(np.clip(c, 0, 1))


# ======================= ground =======================
@reg
def grass(seed=1):
    big = fbm(seed, 2.5, 3)
    mid = fbm(seed + 3, 7, 3)
    c_lo, c_mid, c_hi, c_dry = hexc('#4f7a2f'), hexc('#6b9436'), hexc('#8eab45'), hexc('#a0a04c')
    base = mixc(c_lo, c_mid, smoothstep(0.3, 0.6, big))
    base = mixc(base, c_hi, smoothstep(0.55, 0.85, mid) * 0.6)
    base = mixc(base, c_dry, smoothstep(0.62, 0.8, fbm(seed + 9, 3, 2)) * 0.35)
    # clumps of blades: small cells, each a soft dome; streaks running up the clump
    ids, f1, edge, n = voronoi(seed + 5, 18, 1.0)
    dome = pillow(f1, edge, 2.0, 0.8) * (0.7 + 0.3 * per_id(ids, n, seed + 6))
    streak = pnoise(seed + 8, 70, 1, 4)
    H = wblur(dome * 0.5 + streak * 0.45 + mid * 0.3, 1.5)
    L = light(H, 2.2)
    c = tone(base, L, lo=0.62, top=1.18, bands=3, soft=0.6)
    # a few tiny clover and daisy specks
    r = rng(seed + 11)
    for _ in range(26):
        x, y = r.integers(0, S, 2)
        col = hexc('#f1eedc') if r.random() < 0.6 else hexc('#e8cf55')
        cv2.circle(c, (int(x), int(y)), 2, tuple(col.tolist()), -1, cv2.LINE_AA)
    return finish(c)


@reg
def dirt(seed=2):
    base = mixc(hexc('#7d5f42'), hexc('#987552'), fbm(seed, 3, 3))
    base = mixc(base, hexc('#6a5038'), smoothstep(0.6, 0.8, fbm(seed + 2, 6, 2)) * 0.5)
    ids, f1, edge, n = voronoi(seed + 3, 26, 1.0)
    pv = per_id(ids, n, seed + 4)
    peb = (pv > 0.8) * pillow(f1, edge - 3, 2.0, 0.6) * smoothstep(0, 2, edge)
    clods = fbm(seed + 5, 10, 3)
    H = wblur(clods * 0.6 + peb * 0.5, 1.2)
    L = light(H, 3.5)
    pebc = mixc(hexc('#a89a88'), hexc('#8a7e70'), per_id(ids, n, seed + 8))
    base = mixc(base, pebc, smoothstep(0.05, 0.3, peb))
    c = tone(base, L, lo=0.6, top=1.18)
    c = wander_lines(c, seed + 9, 5, 120, 2, (0.3, 0.22, 0.15), turn=0.45, alpha=0.6)
    return finish(c)


@reg
def mud(seed=3):
    # packed road dirt: warm, lighter than the fields, with set-in pebbles and faint wheel streaks
    base = mixc(hexc('#8a7052'), hexc('#a3896a'), fbm(seed, 3, 3))
    base = mixc(base, hexc('#6f5840'), smoothstep(0.62, 0.82, fbm(seed + 1, 5, 2)) * 0.45)
    ids, f1, edge, n = voronoi(seed + 2, 34, 1.0)
    pv = per_id(ids, n, seed + 3)
    peb = (pv > 0.8) * pillow(f1, edge - 2, 2.0, 0.6) * smoothstep(0, 2, edge)
    H = wblur(fbm(seed + 4, 12, 3) * 0.4 + peb * 0.4 + pnoise(seed + 5, 18, 6, 1) * 0.15, 1.2)
    L = light(H, 3.0)
    base = mixc(base, mixc(hexc('#9c907c'), hexc('#7f7464'), per_id(ids, n, seed + 6)), smoothstep(0.05, 0.3, peb) * 0.7)
    return finish(tone(base, L, lo=0.64, top=1.15))


@reg
def gravel(seed=4):
    ids, f1, edge, n = voronoi(seed, 30, 0.95)
    v = per_id(ids, n, seed + 1)
    stone = smoothstep(0.8, 2.5, edge)
    H = wblur(pillow(f1, edge, 2.2, 0.6) * stone * (0.8 + 0.4 * v), 1.0) + fbm(seed + 2, 20, 2) * 0.08
    pal = [hexc(h) for h in ['#a39a8c', '#8f8a84', '#b2a690', '#7e776e', '#9d9384']]
    pid = (per_id(ids, n, seed + 3) * len(pal)).astype(int).clip(0, len(pal) - 1)
    base = np.stack(pal)[pid]
    base = mixc(hexc('#3f3a33'), base, stone)
    L = light(H, 5.0)
    return finish(tone(base, L, lo=0.55, top=1.22))


@reg
def sand(seed=5):
    base = mixc(hexc('#c9ae84'), hexc('#dcc59a'), fbm(seed, 3, 3))
    warp = fbm(seed + 1, 3, 2) * 40
    yy, xx = np.mgrid[0:S, 0:S]
    rip = np.sin((yy + warp + xx * 0.25) / S * 2 * np.pi * 9) * 0.5 + 0.5
    H = rip * 0.35 + fbm(seed + 2, 20, 2) * 0.2
    L = light(H, 2.5)
    c = tone(base, L, lo=0.78, top=1.1, bands=3)
    r = rng(seed + 3)
    for _ in range(140):
        x, y = r.integers(0, S, 2); col = hexc('#8d7a60') if r.random() < 0.6 else hexc('#efe2c4')
        cv2.circle(c, (int(x), int(y)), 1, tuple(col.tolist()), -1, cv2.LINE_AA)
    return finish(c)


@reg
def cobble(seed=6):
    ids, f1, edge, n = voronoi(seed, 11, 0.85)
    v = per_id(ids, n, seed + 1)
    gap = 2.5 + fbm(seed + 2, 8, 2) * 2
    stone = smoothstep(gap, gap + 3, edge)
    H = wblur(pillow(f1, edge - gap, 2.6, 0.5) * stone * (0.85 + 0.3 * v), 1.6) + (fbm(seed + 3, 24, 2) - 0.5) * 0.06 * stone
    pal = [hexc(h) for h in ['#a19a8e', '#928f8a', '#aa9f8c', '#8a837a', '#a39686', '#979ba0']]
    pid = (per_id(ids, n, seed + 4) * len(pal)).astype(int).clip(0, len(pal) - 1)
    base = np.stack(pal)[pid] * (0.9 + 0.2 * per_id(ids, n, seed + 5))[..., None]
    base = vary(base, seed + 6, 0.05)
    grout = mixc(hexc('#3c362e'), hexc('#4c5a2c'), smoothstep(0.6, 0.75, fbm(seed + 7, 4, 2)))
    base = mixc(grout, base, smoothstep(gap - 0.5, gap + 2.5, edge))
    L = light(H, 5.0)
    hi = np.clip(cavity(H, 4) * 6, 0, 1) * stone
    return finish(tone(base, L, lo=0.56, top=1.2, hi=hi))


@reg
def litter(seed=7):
    s, cx = surface()
    cx.set_source_rgb(*hexc('#3f3121')); cx.paint()
    r = rng(seed)
    cols = [hexc(h) for h in ['#8a5a2a', '#a8742e', '#6e4a26', '#7d6a32', '#5d5a2c', '#b08a3c', '#6a3f22']]
    for i in range(1400):
        x, y = r.uniform(-20, S + 20, 2); ang = r.uniform(0, 6.283); L = r.uniform(18, 34); W = L * r.uniform(0.45, 0.65)
        c = cols[r.integers(len(cols))] * r.uniform(0.75, 1.15) * (0.75 + 0.35 * i / 1400)
        for dx in (-S, 0, S):
            for dy in (-S, 0, S):
                if -40 < x + dx < S + 40 and -40 < y + dy < S + 40:
                    leaf_path(cx, x + dx, y + dy, ang, L, W)
                    grad_fill(cx, x + dx - 10, y + dy - 10, x + dx + 10, y + dy + 10, tuple(np.clip(c * 1.2, 0, 1)), tuple(np.clip(c * 0.7, 0, 1)))
        if r.random() < 0.08:  # twig
            cx.set_source_rgb(*hexc('#4a3626')); cx.set_line_width(2.2)
            cx.move_to(x, y); cx.line_to(x + math.cos(ang) * 50, y + math.sin(ang) * 50); cx.stroke()
    rgb, a = to_rgba(s)
    rgb = vary(rgb, seed + 1, 0.06)
    return finish(rgb)


# ======================= building =======================
def block_wall(seed, rows, minw, maxw, pal, mortar, bevel=10, gapw=3.0, chip=6.0, rowjit=0.15, moss=0.0):
    ids, dist, lx, ly, n = courses(seed, rows, minw, maxw, rowjit=rowjit)
    noise = fbm(seed + 1, 10, 3)
    d = dist + (noise - 0.5) * chip
    face = smoothstep(gapw, gapw + bevel, d)
    v = per_id(ids, n, seed + 2)
    H = wblur(face ** 0.6 * (0.85 + 0.25 * v), 1.5) + (fbm(seed + 3, 30, 2) - 0.5) * 0.08 * face
    pid = (per_id(ids, n, seed + 4) * len(pal)).astype(int).clip(0, len(pal) - 1)
    base = np.stack(pal)[pid] * (0.92 + 0.16 * per_id(ids, n, seed + 5))[..., None]
    base = vary(base, seed + 6, 0.05)
    base = mixc(mortar, base, smoothstep(gapw - 0.5, gapw + 2, d))
    if moss:
        m = smoothstep(0.55, 0.7, fbm(seed + 7, 5, 3)) * moss
        m = np.clip(m * (1 - ly) * 1.6 + (1 - face) * m, 0, 1)
        base = mixc(base, mixc(hexc('#4e6a2a'), hexc('#6f8a34'), fbm(seed + 8, 30, 2)), m)
    L = light(H, 5.0)
    hi = np.clip(cavity(H, 4) * 5, 0, 1) * face
    return tone(base, L, lo=0.56, top=1.18, hi=hi)


@reg
def stone(seed=10):
    pal = [hexc(h) for h in ['#aaa292', '#9d978b', '#b2a894', '#a09482', '#979a99']]
    return finish(block_wall(seed, 8, 55, 120, pal, hexc('#5a5246')))


@reg
def mossstone(seed=11):
    pal = [hexc(h) for h in ['#9c9786', '#8f8d80', '#a39c88', '#8b8676']]
    return finish(block_wall(seed, 8, 55, 120, pal, hexc('#46432e'), moss=1.0))


@reg
def brick(seed=12):
    pal = [hexc(h) for h in ['#a8553c', '#9a4c36', '#b56446', '#8c4532', '#a35c42', '#7f4434']]
    return finish(block_wall(seed, 12, 70, 78, pal, hexc('#b2a690'), bevel=6, gapw=2.6, chip=3, rowjit=0.0))


@reg
def plaster(seed=13):
    base = mixc(hexc('#d9ccb0'), hexc('#ebe1ca'), fbm(seed, 3, 4))
    stain = smoothstep(0.58, 0.78, fbm(seed + 1, 2.5, 4))
    base = mixc(base, hexc('#bfae8c'), stain * 0.45)
    # chips where the stone shows through
    chip = smoothstep(0.76, 0.8, fbm(seed + 2, 4, 4))
    stonebg = block_wall(seed + 3, 8, 50, 100, [hexc('#a39a88'), hexc('#958d7e')], hexc('#5e564a'))
    H = fbm(seed + 4, 20, 3) * 0.12 + (1 - chip) * 0.4
    L = light(wblur(H, 1.0), 3.0)
    c = tone(base, L, lo=0.72, top=1.08, bands=3)
    rim = smoothstep(0.0, 0.5, chip) - smoothstep(0.5, 1.0, chip)
    c = mixc(c, stonebg * 0.95, smoothstep(0.5, 0.9, chip)) * (1 - rim[..., None] * 0.25)
    c = wander_lines(c, seed + 5, 4, 90, 1, (0.45, 0.4, 0.33), turn=0.6, alpha=0.5)
    return finish(c)


def grain(seed, freq, along='y', rings=7, warp=30):
    yy, xx = np.mgrid[0:S, 0:S].astype(float)
    w = fbm(seed, 2, 3) * warp
    if along == 'y':
        g = np.sin((xx + w) / S * 2 * np.pi * rings + fbm(seed + 1, 3, 2) * 6)
        streak = pnoise(seed + 2, freq, 1, 10)
    else:
        g = np.sin((yy + w) / S * 2 * np.pi * rings + fbm(seed + 1, 3, 2) * 6)
        streak = pnoise(seed + 2, freq, 10, 1)
    return g * 0.5 + 0.5, streak


@reg
def timber(seed=20):
    g, st = grain(seed, 60, 'y', rings=9)
    base = mixc(hexc('#4a3424'), hexc('#6a4a32'), st)
    base = mixc(base, hexc('#3a281b'), smoothstep(0.75, 0.95, g) * 0.6)
    H = st * 0.4 + g * 0.15
    L = light(H, 2.0)
    c = tone(base, L, lo=0.7, top=1.15, bands=3)
    return finish(c)


@reg
def darkwood(seed=21):
    g, st = grain(seed, 60, 'x', rings=6)
    base = mixc(hexc('#3a2416'), hexc('#58381f'), st)
    base = mixc(base, hexc('#2a190f'), smoothstep(0.78, 0.96, g) * 0.55)
    H = st * 0.35 + g * 0.1
    return finish(tone(base, light(H, 2.0), lo=0.72, top=1.15, bands=3))


@reg
def planks(seed=22):
    ids, dist, lx, ly, n = courses(seed, 5, 300, 520, rowjit=0.08)
    g, st = grain(seed + 1, 60, 'x', rings=14)
    face = smoothstep(1.5, 7, dist)
    v = per_id(ids, n, seed + 2)
    base = mixc(hexc('#7a5636'), hexc('#9a7048'), st) * (0.85 + 0.3 * v)[..., None]
    base = mixc(base, hexc('#5a3e26'), smoothstep(0.78, 0.97, g) * 0.5)
    base = mixc(hexc('#2c1f14'), base, smoothstep(0.8, 2.4, dist))
    H = face ** 0.7 + st * 0.12
    c = tone(base, light(H, 4.0), lo=0.62, top=1.15, hi=np.clip(cavity(H, 3) * 4, 0, 1) * face)
    # nails near board ends
    r = rng(seed + 3)
    for _ in range(14):
        x, y = r.integers(0, S, 2)
        cv2.circle(c, (int(x), int(y)), 3, (0.16, 0.13, 0.11), -1, cv2.LINE_AA); cv2.circle(c, (int(x) - 1, int(y) - 1), 1, (0.5, 0.46, 0.4), -1, cv2.LINE_AA)
    return finish(c)


@reg
def shingles(seed=23):
    ids, dist, lx, ly, n = courses(seed, 9, 40, 85, rowjit=0.05)
    g, st = grain(seed + 1, 80, 'y', rings=40)
    face = smoothstep(1.2, 5, dist)
    v = per_id(ids, n, seed + 2)
    base = mixc(hexc('#6e5d4a'), hexc('#8d7a62'), st) * (0.85 + 0.3 * v)[..., None]
    base = mixc(hexc('#2a221a'), base, smoothstep(0.6, 2.0, dist))
    # each shingle tips out at its lower edge, so it is darker at the top (under the row above)
    H = face * (0.4 + 0.6 * ly) + st * 0.1
    c = tone(base, light(H, 4.0), lo=0.6, top=1.15)
    c = c * (0.72 + 0.28 * smoothstep(0.0, 0.35, ly))[..., None]
    return finish(c)


@reg
def tiles(seed=24):
    ids, dist, lx, ly, n = courses(seed, 8, 58, 66, rowjit=0.0)
    v = per_id(ids, n, seed + 1)
    curve = np.sin(np.clip(lx, 0, 1) * np.pi)
    face = smoothstep(0.8, 4, dist)
    H = curve * 0.7 * face + ly * 0.35 + (fbm(seed + 2, 30, 2) - 0.5) * 0.05
    pal = [hexc(h) for h in ['#b45a38', '#a44f32', '#c26a42', '#9c4a30', '#b9643e']]
    pid = (per_id(ids, n, seed + 3) * len(pal)).astype(int).clip(0, len(pal) - 1)
    base = np.stack(pal)[pid] * (0.9 + 0.2 * v)[..., None]
    base = mixc(base, hexc('#6a6a3a'), smoothstep(0.7, 0.82, fbm(seed + 4, 6, 3)) * 0.35)
    base = mixc(hexc('#2c1a12'), base, smoothstep(0.3, 1.8, dist))
    c = tone(base, light(H, 5.0), lo=0.55, top=1.2, hi=np.clip(cavity(H, 3) * 4, 0, 1) * face)
    c = c * (0.62 + 0.38 * smoothstep(0.0, 0.3, ly))[..., None]
    return finish(c)


@reg
def slate(seed=25):
    ids, dist, lx, ly, n = courses(seed, 9, 60, 110, rowjit=0.05)
    v = per_id(ids, n, seed + 1)
    face = smoothstep(1.0, 4.5, dist)
    H = face * (0.3 + 0.7 * ly) + (fbm(seed + 2, 16, 3) - 0.5) * 0.12
    pal = [hexc(h) for h in ['#4f5866', '#5a6270', '#464f5c', '#606671', '#525a63']]
    pid = (per_id(ids, n, seed + 3) * len(pal)).astype(int).clip(0, len(pal) - 1)
    base = np.stack(pal)[pid] * (0.9 + 0.2 * v)[..., None]
    base = mixc(hexc('#1d2026'), base, smoothstep(0.4, 1.8, dist))
    c = tone(base, light(H, 5.0), lo=0.58, top=1.25, hi=np.clip(cavity(H, 3) * 4, 0, 1) * face)
    c = c * (0.7 + 0.3 * smoothstep(0.0, 0.3, ly))[..., None]
    return finish(c)


@reg
def thatch(seed=26):
    rows = 7
    yy, xx = np.mgrid[0:S, 0:S].astype(float)
    ragged = (fbm(seed, 12, 2, 1, 0.3) - 0.5) * 22
    rowf = (yy + ragged) / S * rows
    ly = rowf - np.floor(rowf)
    strand = pnoise(seed + 1, 110, 1, 14)
    strand2 = pnoise(seed + 2, 60, 1, 8)
    base = mixc(hexc('#8a6a3c'), hexc('#c4a062'), strand)
    base = mixc(base, hexc('#6d5a3a'), smoothstep(0.65, 0.85, fbm(seed + 3, 4, 3)) * 0.4)
    H = ly * 0.8 + strand * 0.35 + strand2 * 0.2
    c = tone(base, light(H, 3.0), lo=0.62, top=1.16)
    c = c * (0.5 + 0.5 * smoothstep(0.0, 0.45, ly))[..., None]
    return finish(c)


@reg
def bark(seed=30):
    ids, f1, edge, n = voronoi(seed, 7, 0.9, aspect=(1.6, 0.4), ky=0.28)
    crev = smoothstep(1.0, 7, edge + (pnoise(seed + 9, 30, 1, 5) - 0.5) * 6)
    st = pnoise(seed + 1, 50, 1, 6)
    base = mixc(hexc('#5e5244'), hexc('#7b6d5a'), st) * (0.9 + 0.2 * per_id(ids, n, seed + 2))[..., None]
    base = mixc(base, hexc('#6a7a4a'), smoothstep(0.66, 0.8, fbm(seed + 3, 4, 3)) * 0.4)
    base = mixc(hexc('#3a2e24'), base, crev)
    H = wblur(crev ** 0.7, 1.5) + st * 0.3
    return finish(tone(base, light(H, 4.0), lo=0.55, top=1.18))


@reg
def rock(seed=31):
    ids, f1, edge, n = voronoi(seed, 4, 1.0)
    r = rng(seed + 1)
    ax, ay, c0 = r.uniform(-1, 1, n), r.uniform(-1, 1, n), r.uniform(0, 1, n)
    yy, xx = np.mgrid[0:S, 0:S].astype(float)
    plane = (ax[ids] * xx + ay[ids] * yy) / S * 0.6 + c0[ids]
    H = plane * smoothstep(0, 18, edge) + fbm(seed + 2, 8, 4) * 0.35
    crack = np.zeros((S, S))
    base = mixc(hexc('#837d72'), hexc('#a39b8c'), fbm(seed + 5, 4, 3))
    lich = smoothstep(0.7, 0.8, fbm(seed + 6, 6, 3))
    base = mixc(base, hexc('#9a9a5a'), lich * 0.45)
    c = tone(base, light(H, 5.0), lo=0.52, top=1.22, hi=np.clip(cavity(H, 5) * 4, 0, 1))
    c = c * (1 - crack[..., None] * 0.35)
    return finish(c)


@reg
def hay(seed=32):
    s, cx = surface()
    cx.set_source_rgb(*hexc('#7a5e2c')); cx.paint()
    r = rng(seed)
    for i in range(2600):
        x, y = r.uniform(0, S, 2); ang = r.uniform(0, 6.283); L = r.uniform(30, 90)
        k = 0.7 + 0.5 * i / 2600 * r.uniform(0.7, 1.2)
        col = np.clip(hexc('#d2ad58') * k * np.array([1.0, r.uniform(0.92, 1.04), r.uniform(0.8, 1.0)]), 0, 1)
        cx.set_line_width(r.uniform(1.2, 2.6)); cx.set_line_cap(cairo.LINE_CAP_ROUND)
        for dx in (-S, 0, S):
            for dy in (-S, 0, S):
                cx.move_to(x + dx, y + dy); cx.curve_to(x + dx + math.cos(ang) * L * 0.3, y + dy + math.sin(ang) * L * 0.3 + 4, x + dx + math.cos(ang) * L * 0.7, y + dy + math.sin(ang) * L * 0.7 - 3, x + dx + math.cos(ang) * L, y + dy + math.sin(ang) * L)
                cx.set_source_rgb(*col); cx.stroke()
    rgb, _ = to_rgba(s)
    return finish(vary(rgb, seed + 1, 0.06))


@reg
def white(seed=33):
    base = mixc(hexc('#dcdcd4'), hexc('#ecece6'), fbm(seed, 4, 3))
    return finish(base)


@reg
def metal(seed=34):
    base = mixc(hexc('#4a4c52'), hexc('#6a6d74'), fbm(seed, 3, 3))
    brush = pnoise(seed + 1, 120, 12, 1)
    base = base * (0.9 + 0.2 * brush)[..., None]
    rust = smoothstep(0.74, 0.82, fbm(seed + 2, 6, 3))
    base = mixc(base, hexc('#7a4a2c'), rust * 0.7)
    c = base.copy()
    r = rng(seed + 3)
    for _ in range(40):  # scratches
        x, y = r.uniform(0, S, 2); a = r.uniform(0, 6.283); L = r.uniform(10, 50)
        cv2.line(c, (int(x), int(y)), (int(x + math.cos(a) * L), int(y + math.sin(a) * L)), (0.62, 0.63, 0.66), 1, cv2.LINE_AA)
    return finish(c)


def weave(seed, freq=128):
    yy, xx = np.mgrid[0:S, 0:S].astype(float)
    a = np.sin(xx / S * 2 * np.pi * freq) * np.sin(yy / S * 2 * np.pi * freq)
    return a * 0.5 + 0.5


@reg
def linen(seed=35):
    base = mixc(hexc('#c0b292'), hexc('#d6cbb0'), fbm(seed, 3, 3))
    fold = fbm(seed + 1, 2.5, 3, 1, 0.4)
    H = fold * 0.7 + weave(seed) * 0.05
    c = tone(base, light(H, 2.0), lo=0.75, top=1.08, bands=3)
    c = c * (0.94 + 0.06 * weave(seed))[..., None]
    c = mixc(c, c * 0.82, smoothstep(0.66, 0.82, fbm(seed + 2, 3, 3)) * 0.6)
    return finish(c)


@reg
def cloth(seed=36):
    # awning canvas: red and cream stripes, sun-faded, with soft sags
    yy, xx = np.mgrid[0:S, 0:S].astype(float)
    stripe = (np.floor(xx / S * 6) % 2)
    base = mixc(hexc('#e2d6b8'), hexc('#a83a2c'), stripe)
    base = mixc(base, base * 0.8 + 0.1, smoothstep(0.6, 0.8, fbm(seed, 3, 3)) * 0.5)
    sag = fbm(seed + 1, 2, 3, 0.4, 1)
    c = tone(base, light(sag * 0.8, 2.0), lo=0.75, top=1.08, bands=3)
    c = c * (0.93 + 0.07 * weave(seed, 96))[..., None]
    return finish(c)


# ======================= foliage cut-outs (cards: v = 0 at the bottom of the image is the card base) =======================
def cutout(rgb, a):
    rgb = dilate_rgb(rgb, a)
    return np.dstack([np.clip(rgb, 0, 1), a])


@reg
def leaves(seed=40):
    s, cx = surface()
    r = rng(seed)
    base = hexc('#5b8a2e')
    # a rounded clump: dark leaves at the back, lit ones on top, light from the upper left
    N = 900
    for i in range(N):
        depth = i / N
        rad = 236 * math.sqrt(r.random()) * (1.0 - 0.15 * depth)
        th = r.uniform(0, 6.283)
        x = 256 + math.cos(th) * rad; y = 256 + math.sin(th) * rad * 0.92
        lightness = np.clip(0.5 + (-(x - 256) * 0.5 - (y - 256) * 0.7) / 320 + (depth - 0.5) * 0.5, 0, 1)
        L = r.uniform(26, 40); W = L * r.uniform(0.5, 0.65); ang = th + r.uniform(-0.8, 0.8)
        c = shade_leaf(base * np.array([1, r.uniform(0.92, 1.06), r.uniform(0.85, 1.1)]), depth, lightness)
        leaf_path(cx, x, y, ang, L, W)
        grad_fill(cx, x - 8, y - 8, x + 10, y + 10, tuple(np.clip(np.array(c) * 1.15, 0, 1)), tuple(np.clip(np.array(c) * 0.75, 0, 1)))
    rgb, a = to_rgba(s)
    return cutout(rgb, a)


@reg
def bushleaf(seed=41):
    s, cx = surface()
    r = rng(seed)
    base = hexc('#4f7f2a')
    N = 700
    for i in range(N):
        depth = i / N
        rad = 230 * math.sqrt(r.random()) * (1 - 0.2 * depth)
        th = r.uniform(0, 6.283)
        x = 256 + math.cos(th) * rad; y = 270 + math.sin(th) * rad * 0.85
        lightness = np.clip(0.5 + (-(x - 256) * 0.5 - (y - 256) * 0.7) / 300 + (depth - 0.5) * 0.6, 0, 1)
        L = r.uniform(34, 52); W = L * r.uniform(0.6, 0.8); ang = th + r.uniform(-0.6, 0.6)
        c = shade_leaf(base, depth, lightness)
        leaf_path(cx, x, y, ang, L, W)
        grad_fill(cx, x - 10, y - 10, x + 12, y + 12, tuple(np.clip(np.array(c) * 1.15, 0, 1)), tuple(np.clip(np.array(c) * 0.72, 0, 1)))
    rgb, a = to_rgba(s)
    return cutout(rgb, a)


@reg
def pine(seed=42):
    # a fir bough: stem from the bottom centre to the tip; needle tufts painted as soft dark-to-lit clumps
    s, cx = surface()
    r = rng(seed)
    cx.set_line_cap(cairo.LINE_CAP_ROUND)
    dark, mid, lit = hexc('#1f3326'), hexc('#2e4d33'), hexc('#557a45')
    cx.set_source_rgb(*hexc('#3b2c20')); cx.set_line_width(8); cx.move_to(256, S); cx.line_to(256, 20); cx.stroke()
    for layer, col in enumerate([dark, mid, lit]):
        for t in np.linspace(0.03, 0.95, 18):
            y = S - t * S * 0.96
            half = (1 - t) * 220 + 26
            for side in (-1, 1):
                L = half * r.uniform(0.8, 1.05)
                x1 = 256 + side * L; y1 = y + L * 0.32
                if layer == 0:
                    cx.set_source_rgb(*hexc('#3b2c20')); cx.set_line_width(3.5); cx.move_to(256, y); cx.line_to(x1, y1); cx.stroke()
                for k in np.linspace(0.12, 1.0, max(3, int(L / 26))):
                    px = 256 + (x1 - 256) * k + r.uniform(-6, 6); py = y + (y1 - y) * k + r.uniform(-6, 6) - layer * 5
                    size = (34 - layer * 7) * (1.15 - 0.45 * k)
                    base_a = math.atan2(y1 - y, x1 - 256)
                    for nd in range(14):
                        a = base_a + r.uniform(-1.3, 1.3) - (0.3 if layer == 2 else 0)
                        ln = size * r.uniform(0.6, 1.1)
                        c = col * r.uniform(0.85, 1.15) * (1.1 if math.sin(a) < 0 else 0.9)
                        g = cairo.LinearGradient(px, py, px + math.cos(a) * ln, py + math.sin(a) * ln)
                        g.add_color_stop_rgb(0, *np.clip(c * 0.7, 0, 1)); g.add_color_stop_rgb(1, *np.clip(c * 1.2, 0, 1))
                        cx.set_source(g); cx.set_line_width(r.uniform(2.2, 3.4))
                        cx.move_to(px, py); cx.line_to(px + math.cos(a) * ln, py + math.sin(a) * ln); cx.stroke()
    rgb, a = to_rgba(s)
    return cutout(rgb, a)


def blade_clump(cx, r, n, x0, x1, hmin, hmax, cols, lean=0.35, wmin=5, wmax=10):
    for i in range(n):
        bx = r.uniform(x0, x1); h = r.uniform(hmin, hmax); w = r.uniform(wmin, wmax)
        bend = r.uniform(-lean, lean) * h
        tipx = bx + bend; tipy = S - h
        col = cols[r.integers(len(cols))] * r.uniform(0.85, 1.15) * (0.8 + 0.35 * i / n)
        g = cairo.LinearGradient(0, S, 0, tipy)
        g.add_color_stop_rgb(0, *np.clip(col * 0.55, 0, 1)); g.add_color_stop_rgb(1, *np.clip(col * 1.15, 0, 1))
        cx.move_to(bx - w / 2, S)
        cx.curve_to(bx - w / 2, S - h * 0.5, tipx - w * 0.2, tipy + h * 0.2, tipx, tipy)
        cx.curve_to(tipx + w * 0.2, tipy + h * 0.2, bx + w / 2, S - h * 0.5, bx + w / 2, S)
        cx.close_path(); cx.set_source(g); cx.fill()


@reg
def blades(seed=43):
    s, cx = surface()
    r = rng(seed)
    cols = [hexc(h) for h in ['#5f8f34', '#79a03c', '#4c7a2c', '#8aaa44']]
    blade_clump(cx, r, 70, 20, S - 20, 180, 470, cols, 0.35, 8, 16)
    rgb, a = to_rgba(s)
    return cutout(rgb, a)


@reg
def reeds(seed=44):
    s, cx = surface()
    r = rng(seed)
    cols = [hexc(h) for h in ['#8a9a46', '#a2a852', '#76883c', '#b4b05a']]
    blade_clump(cx, r, 46, 30, S - 30, 300, 500, cols, 0.15, 5, 9)
    for i in range(16):  # seed heads
        x = r.uniform(50, S - 50); y = r.uniform(20, 160)
        g = cairo.LinearGradient(x - 8, y, x + 8, y)
        c = hexc('#c9b468') * r.uniform(0.85, 1.1)
        g.add_color_stop_rgb(0, *np.clip(c * 1.15, 0, 1)); g.add_color_stop_rgb(1, *np.clip(c * 0.7, 0, 1))
        cx.save(); cx.translate(x, y); cx.scale(7, 30); cx.arc(0, 0, 1, 0, 6.283); cx.restore(); cx.set_source(g); cx.fill()
        cx.set_source_rgb(*hexc('#7d8a40')); cx.set_line_width(3); cx.move_to(x, y + 28); cx.line_to(x + r.uniform(-20, 20), S); cx.stroke()
    rgb, a = to_rgba(s)
    return cutout(rgb, a)


@reg
def fern(seed=45):
    s, cx = surface()
    r = rng(seed)
    cx.set_line_cap(cairo.LINE_CAP_ROUND)
    for f in range(11):
        a0 = -math.pi / 2 + (f - 5) * 0.26 + r.uniform(-0.08, 0.08)
        L = r.uniform(330, 450); bend = (a0 + math.pi / 2) * 1.3 + r.uniform(-0.15, 0.15)
        col = hexc('#4f8030') * r.uniform(0.75, 1.15)
        pts = [(256.0, S - 6.0)]; ang = a0
        for k in range(1, 46):
            ang = a0 + bend * (k / 45) ** 2
            x, y = pts[-1]; pts.append((x + math.cos(ang) * L / 45, y + math.sin(ang) * L / 45))
        for i in range(3, len(pts)):
            k = i / len(pts); ln = (1 - k) ** 0.8 * 46 + 6
            dx, dy = pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]; t = math.atan2(dy, dx)
            for sgn in (-1, 1):
                leaf_path(cx, pts[i][0], pts[i][1], t + sgn * 1.05, ln, ln * 0.32)
                c = col * (1.12 if sgn < 0 else 0.82) * (0.85 + 0.3 * k)
                grad_fill(cx, pts[i][0], pts[i][1], pts[i][0] + math.cos(t + sgn) * ln, pts[i][1] + math.sin(t + sgn) * ln, tuple(np.clip(c * 0.8, 0, 1)), tuple(np.clip(c * 1.15, 0, 1)))
        cx.set_source_rgb(*np.clip(col * 0.55, 0, 1)); cx.set_line_width(3)
        cx.move_to(*pts[0])
        for p in pts[1:]:
            cx.line_to(*p)
        cx.stroke()
    rgb, a = to_rgba(s)
    return cutout(rgb, a)


@reg
def flowers(seed=46):
    s, cx = surface()
    r = rng(seed)
    cx.set_line_cap(cairo.LINE_CAP_ROUND)
    blade_clump(cx, r, 26, 20, S - 20, 80, 220, [hexc('#5f8f34'), hexc('#4c7a2c')], 0.3, 6, 11)
    heads = [hexc(h) for h in ['#f4f0e2', '#f1cf48', '#a77ad0', '#e05a4a', '#f4f0e2', '#7fa0e0']]
    for i in range(22):
        x = r.uniform(40, S - 40); y = r.uniform(60, 320); col = heads[r.integers(len(heads))]
        cx.set_source_rgb(*hexc('#4d7a2c')); cx.set_line_width(3.5)
        cx.move_to(x, y); cx.curve_to(x + r.uniform(-20, 20), y + (S - y) * 0.5, x, S - 30, x + r.uniform(-30, 30), S); cx.stroke()
        rad = r.uniform(12, 20)
        for p in range(6):
            a = p / 6 * 6.283 + r.uniform(0, 0.4)
            leaf_path(cx, x, y, a, rad, rad * 0.75)
            grad_fill(cx, x - rad, y - rad, x + rad, y + rad, tuple(np.clip(col * 1.08, 0, 1)), tuple(np.clip(col * 0.72, 0, 1)))
        cx.set_source_rgb(*hexc('#e6b030')); cx.arc(x, y, rad * 0.32, 0, 6.283); cx.fill()
    rgb, a = to_rgba(s)
    return cutout(rgb, a)


# ======================= tree crowns (opaque, tileable) =======================
def leaf_mass(seed, bg, cols, n, lmin, lmax, wr=(0.5, 0.65), needle=False):
    s, cx = surface()
    cx.set_source_rgb(*hexc(bg)); cx.paint()
    r = rng(seed)
    cx.set_line_cap(cairo.LINE_CAP_ROUND)
    for i in range(n):
        x, y = r.uniform(0, S, 2); depth = i / n
        c = cols[r.integers(len(cols))] * (0.62 + 0.5 * depth) * r.uniform(0.9, 1.1)
        for dx in (-S, 0, S):
            for dy in (-S, 0, S):
                if not (-60 < x + dx < S + 60 and -60 < y + dy < S + 60):
                    continue
                if needle:
                    for k in range(9):
                        a = r.uniform(0, 6.283); L = r.uniform(lmin, lmax)
                        g = cairo.LinearGradient(x + dx, y + dy, x + dx + math.cos(a) * L, y + dy + math.sin(a) * L)
                        g.add_color_stop_rgb(0, *np.clip(c * 0.6, 0, 1)); g.add_color_stop_rgb(1, *np.clip(c * 1.2, 0, 1))
                        cx.set_source(g); cx.set_line_width(2.6)
                        cx.move_to(x + dx, y + dy); cx.line_to(x + dx + math.cos(a) * L, y + dy + math.sin(a) * L); cx.stroke()
                else:
                    ang = r.uniform(0, 6.283); L = r.uniform(lmin, lmax); W = L * r.uniform(*wr)
                    leaf_path(cx, x + dx, y + dy, ang, L, W)
                    grad_fill(cx, x + dx - 12, y + dy - 12, x + dx + 12, y + dy + 12, tuple(np.clip(c * 1.2, 0, 1)), tuple(np.clip(c * 0.7, 0, 1)))
    rgb, _ = to_rgba(s)
    return finish(vary(rgb, seed + 1, 0.06))


@reg
def canopy(seed=50):
    return leaf_mass(seed, '#1e3314', [hexc('#5b8a2e'), hexc('#6f9a36'), hexc('#4c7a28'), hexc('#82a640')], 1700, 26, 42)


@reg
def needles(seed=51):
    return leaf_mass(seed, '#14241a', [hexc('#2f5034'), hexc('#3d6040'), hexc('#26422c'), hexc('#4a6e44')], 900, 14, 26, needle=True)


def spare():
    return finish(solid(np.array([0.85, 0.85, 0.82])))
for _k in ('spare1', 'spare2', 'spare3', 'spare4', 'spare5', 'spare6'):
    TEX[_k] = spare


def build(only=None, out='.'):
    tiles = {}
    for k in ATL:
        if only and k not in only:
            continue
        img = TEX[k]()
        tiles[k] = img
        print('painted', k, (img[..., :3].reshape(-1, 3).mean(0) * 255).astype(int))
    return tiles


# average colour of the previous atlas per tile: lighting and vertex tints were balanced against these,
# so each new tile keeps the old brightness (roads a little lighter so they read)
OLD_MEAN = {'grass': (87, 114, 42), 'dirt': (101, 77, 53), 'cobble': (100, 94, 84), 'stone': (139, 132, 117), 'plaster': (205, 195, 173), 'timber': (73, 53, 37),
            'planks': (111, 81, 51), 'thatch': (123, 102, 60), 'tiles': (129, 66, 38), 'bark': (92, 83, 69), 'hay': (173, 143, 69), 'rock': (127, 119, 106),
            'white': (225, 225, 220), 'leaves': (76, 105, 37), 'pine': (34, 62, 34), 'cloth': (159, 107, 88), 'blades': (70, 89, 31), 'brick': (135, 81, 60),
            'slate': (67, 73, 80), 'mud': (118, 94, 68), 'metal': (74, 75, 79), 'mossstone': (106, 107, 84), 'litter': (74, 58, 33), 'gravel': (125, 118, 107),
            'sand': (176, 155, 116), 'flowers': (131, 131, 85), 'fern': (63, 104, 34), 'bushleaf': (56, 87, 29), 'shingles': (99, 87, 71), 'darkwood': (60, 38, 24),
            'linen': (176, 165, 139), 'reeds': (93, 97, 41), 'canopy': (70, 100, 40), 'needles': (40, 66, 44),
            'spare1': (216, 216, 210), 'spare2': (216, 216, 210), 'spare3': (216, 216, 210), 'spare4': (216, 216, 210), 'spare5': (216, 216, 210), 'spare6': (216, 216, 210)}


def lum(c):
    return c[..., 0] * 0.299 + c[..., 1] * 0.587 + c[..., 2] * 0.114


def match(k, img):
    a = img[..., 3]; m = a > 0.5
    cur = lum(img[..., :3])[m].mean()
    tgt = lum(np.array(OLD_MEAN[k], float) / 255)
    img = img.copy(); img[..., :3] = np.clip(img[..., :3] * (tgt / max(cur, 1e-3)), 0, 1)
    return img


def atlas(tiles, out):
    rows = (len(ATL) + 7) // 8
    big = np.zeros((S * rows, S * 8, 4))
    for i, k in enumerate(ATL):
        x, y = (i % 8) * S, (i // 8) * S
        big[y:y + S, x:x + S] = match(k, tiles[k])
    rgb = (np.clip(big[..., :3], 0, 1) * 255 + 0.5).astype(np.uint8)
    a = (np.clip(big[..., 3], 0, 1) * 255 + 0.5).astype(np.uint8)
    cv2.imwrite(os.path.join(out, 'mat_c.jpg'), cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 90])
    cv2.imwrite(os.path.join(out, 'mat_a.png'), a, [cv2.IMWRITE_PNG_COMPRESSION, 9])
    prev = rgb.astype(float) * (a[..., None] / 255) + np.array([255, 0, 255]) * (1 - a[..., None] / 255)
    cv2.imwrite('/tmp/atlas_preview.jpg', cv2.cvtColor(cv2.resize(prev.astype(np.uint8), (2048, 256 * rows), interpolation=cv2.INTER_AREA), cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 88])


if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else '.'
    only = sys.argv[2].split(',') if len(sys.argv) > 2 else None
    tiles = build(only, out)
    if only:
        row = np.concatenate([tiles[k] for k in only], 1)
        prev = row[..., :3] * row[..., 3:] + np.array([1, 0, 1]) * (1 - row[..., 3:])
        cv2.imwrite('/tmp/tex_try.jpg', cv2.cvtColor((prev * 255).astype(np.uint8), cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 88])
    else:
        atlas(tiles, out)
