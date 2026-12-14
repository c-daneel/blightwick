"""Blightwick material set: 32 tileable 256px layers -> tex/mat_c.png (sRGB albedo + alpha)
and tex/mat_n.png (tangent-space normal, alpha = gloss). Grid: 8 columns x 4 rows.
Image top is v = 1 in game (the loader flips rows)."""
import math, sys
import numpy as np, cv2
import cairocffi as cairo
from scipy.spatial import cKDTree

S = 256
YY, XX = np.mgrid[0:S, 0:S].astype(np.float32)
R = lambda seed: np.random.default_rng(seed)


def hexc(h):
    h = h.lstrip('#'); return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)], np.float32)


def norm(a, lo=1, hi=99):
    l, h = np.percentile(a, lo), np.percentile(a, hi)
    return np.clip((a - l) / (h - l + 1e-6), 0, 1).astype(np.float32)


def vnoise(cx, cy, seed):
    g = R(seed).random((cy, cx)).astype(np.float32)
    big = np.tile(g, (3, 3))
    up = cv2.resize(big, (S * 3, S * 3), interpolation=cv2.INTER_CUBIC)
    return up[S:2 * S, S:2 * S]


def fbm(c, oct, seed, gain=0.5, cy=None):
    cy = cy or c
    t = np.zeros((S, S), np.float32); a = 1.0; tot = 0
    for i in range(oct):
        t += vnoise(c * 2 ** i, cy * 2 ** i, seed + i * 101) * a; tot += a; a *= gain
    return norm(t / tot)


def blur(img, s):
    p = int(s * 3) + 1
    big = np.pad(img, ((p, p), (p, p)) + ((0, 0),) * (img.ndim - 2), mode='wrap')
    return cv2.GaussianBlur(big, (0, 0), s)[p:-p, p:-p]


def warp(img, wx, wy, amt):
    mx = ((XX + (wx - 0.5) * 2 * amt) % S).astype(np.float32); my = ((YY + (wy - 0.5) * 2 * amt) % S).astype(np.float32)
    return cv2.remap(img, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_WRAP)


def voronoi(n, seed, warpamt=0, sx=1.0, sy=1.0, pts=None):
    pts = R(seed).random((n, 2)) * S if pts is None else pts
    qx, qy = XX.copy(), YY.copy()
    if warpamt:
        qx = qx + (fbm(4, 3, seed + 7) - 0.5) * 2 * warpamt; qy = qy + (fbm(4, 3, seed + 9) - 0.5) * 2 * warpamt
    # anisotropic cells: scale the space, keep it periodic
    tree = cKDTree(np.stack([pts[:, 0] * sx, pts[:, 1] * sy], 1) % [S * sx, S * sy], boxsize=[S * sx, S * sy])
    d, i = tree.query(np.stack([(qx.ravel() % S) * sx, (qy.ravel() % S) * sy], 1), k=2)
    return d[:, 0].reshape(S, S).astype(np.float32), d[:, 1].reshape(S, S).astype(np.float32), i[:, 0].reshape(S, S)


def mix(a, b, t):
    t = t[..., None] if np.ndim(t) == 2 else t
    return a * (1 - t) + b * t


def col(c, shape=(S, S)):
    return np.broadcast_to(np.asarray(c, np.float32), shape + (3,)).copy()


def sstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)


def cavity(h, s=3.0, k=2.0):
    return np.clip(1 + (h - blur(h, s)) * k, 0.4, 1.25)


# ---------- cairo helpers ----------
def surf():
    s = cairo.ImageSurface(cairo.FORMAT_ARGB32, S, S); return s, cairo.Context(s)


def surf_rgba(s):
    a = np.frombuffer(s.get_data(), np.uint8).reshape(S, S, 4).astype(np.float32) / 255
    al = a[..., 3]; rgb = a[..., [2, 1, 0]] / np.maximum(al[..., None], 1e-4)
    return np.clip(rgb, 0, 1), al


def tiled(fn, x, y, m=40):
    """call fn at (x, y) and its wrapped copies near the edges so strokes tile"""
    for dx in (-S, 0, S):
        for dy in (-S, 0, S):
            if -m <= x + dx <= S + m and -m <= y + dy <= S + m: fn(x + dx, y + dy)


def dilate_rgb(rgb, al):
    """push colour out into transparent texels so mipmaps don't fringe dark"""
    m = (al > 0.05).astype(np.uint8)
    out = rgb.copy()
    for _ in range(24):
        if m.all(): break
        k = np.ones((3, 3), np.uint8)
        acc = cv2.filter2D(out * m[..., None], -1, k.astype(np.float32), borderType=cv2.BORDER_REFLECT)
        cnt = cv2.filter2D(m.astype(np.float32), -1, k.astype(np.float32), borderType=cv2.BORDER_REFLECT)
        grow = (cnt > 0) & (m == 0)
        out[grow] = acc[grow] / cnt[grow][:, None]
        m = (m | grow).astype(np.uint8)
    return out


# ---------- materials: each returns (rgb, alpha|None, height, gloss, normal strength) ----------
def m_grass():
    base = fbm(3, 5, 11)
    c = mix(col(hexc('3d5a22')), col(hexc('6f8a34')), base)
    dirt = sstep(0.2, 0.08, fbm(5, 4, 12)) * 0.8
    c = mix(c, col(hexc('5e4a30')), dirt * 0.8)
    s, cx = surf(); r = R(13)
    cx.set_line_cap(cairo.LINE_CAP_ROUND)
    for i in range(3600):
        x, y = r.random() * S, r.random() * S; L = 5 + r.random() * 10; a = r.random() * 6.283
        g = r.random(); k = 0.6 + 0.6 * r.random()
        rgb = (0.20 + 0.25 * g) * k, (0.32 + 0.28 * g) * k, (0.10 + 0.10 * g) * k
        if r.random() < 0.08: rgb = (0.55, 0.52, 0.28)
        w = 0.8 + r.random() * 1.0
        def f(px, py):
            cx.set_source_rgba(*rgb, 0.9); cx.set_line_width(w); cx.move_to(px, py); cx.line_to(px + math.cos(a) * L, py + math.sin(a) * L); cx.stroke()
        tiled(f, x, y, 20)
    for i in range(40):  # a few tiny flowers
        x, y = r.random() * S, r.random() * S; cc = [(0.95, 0.92, 0.6), (0.95, 0.95, 0.9), (0.75, 0.6, 0.9)][i % 3]
        tiled(lambda px, py: (cx.set_source_rgba(*cc, 1), cx.arc(px, py, 1.3, 0, 6.3), cx.fill()), x, y, 4)
    rgb, al = surf_rgba(s)
    al = al * (1 - dirt * 0.65)
    c = mix(c, rgb, al)
    h = al * 0.7 + base * 0.3
    return c * (0.8 + 0.25 * cavity(h, 2, 1.5)[..., None]), None, h, 0.08, 3.0


def m_dirt(seed=20, tone='6b5238', pebbles=70):
    b = fbm(3, 5, seed)
    c = mix(col(hexc(tone) * 0.78), col(hexc(tone) * 1.18), b)
    c *= (0.9 + 0.2 * fbm(16, 2, seed + 1))[..., None]
    s, cx = surf(); r = R(seed + 2)
    for i in range(pebbles):
        x, y = r.random() * S, r.random() * S; rr = 0.9 + r.random() ** 3 * 3; g = 0.2 + r.random() * 0.16; a = r.random() * 3
        def f(px, py):
            cx.save(); cx.translate(px, py); cx.rotate(a); cx.scale(1, 0.6 + r.random() * 0.4)
            gr = cairo.RadialGradient(-rr * 0.3, -rr * 0.3, 0, 0, 0, rr); gr.add_color_stop_rgba(0, g + 0.1, g + 0.07, g + 0.03, 1); gr.add_color_stop_rgba(1, g * 0.7, g * 0.6, g * 0.48, 1)
            cx.set_source(gr); cx.arc(0, 0, rr, 0, 6.3); cx.fill(); cx.restore()
        tiled(f, x, y, 10)
    rgb, al = surf_rgba(s)
    F1, F2, _ = voronoi(24, seed + 3, warpamt=10)
    crack = sstep(1.6, 0.4, F2 - F1) * sstep(0.55, 0.75, fbm(4, 3, seed + 4))
    h = b * 0.4 + al * 0.6 - crack * 0.3
    c = mix(c, rgb, al) * (1 - crack * 0.45)[..., None]
    return c * cavity(h, 2, 1.2)[..., None], None, h, 0.06, 4.0


def m_cobble():
    F1, F2, ID = voronoi(120, 30, warpamt=4)
    e = F2 - F1
    stone = sstep(0.8, 2.0, e)
    dome = np.sqrt(np.clip(e / 5.5, 0, 1))
    r = R(31); tint = r.random(ID.max() + 1)[ID]; tint2 = r.random(ID.max() + 1)[ID]
    sc = mix(col(hexc('4f4c47')), col(hexc('746e65')), tint)
    sc = mix(sc, col(hexc('7d6a55')), (tint2 > 0.7) * 0.6)
    n = fbm(16, 3, 32)
    sc *= (0.8 + 0.35 * n)[..., None] * (0.75 + 0.3 * dome)[..., None]
    mortar = mix(col(hexc('3e382f')), col(hexc('4a5034')), sstep(0.6, 0.8, fbm(6, 3, 33)))
    c = mix(mortar, sc, stone)
    h = dome * stone * 0.85 + n * 0.08
    gloss = 0.04 + 0.14 * stone * (0.4 + 0.6 * dome)
    return c * cavity(h, 3, 1.2)[..., None], None, h, gloss, 4.5


def blocks(seed, rows, wmin, wmax, mortar=3, chip=4):
    """running bond blocks: returns edge distance, block id, row"""
    r = R(seed); rh = S / rows
    E = np.zeros((S, S), np.float32); ID = np.zeros((S, S), np.int32); nid = 0
    for ri in range(rows):
        y0 = int(round(ri * rh)); y1 = int(round((ri + 1) * rh))
        xs = [0.0]
        while xs[-1] < S: xs.append(xs[-1] + wmin + r.random() * (wmax - wmin))
        xs = np.array(xs) * S / xs[-1]; off = r.random() * S
        for k in range(len(xs) - 1):
            a, b = xs[k] + off, xs[k + 1] + off
            xx = (XX[y0:y1] - a) % S
            inb = xx < (b - a)
            d = np.minimum(np.minimum(xx, (b - a) - xx), np.minimum(YY[y0:y1] - y0, y1 - 1 - YY[y0:y1]))
            E[y0:y1][inb] = d[inb]; ID[y0:y1][inb] = nid; nid += 1
    jag = (fbm(8, 3, seed + 1) - 0.5) * chip
    return E + jag, ID, nid


def m_stone(seed=40, base=('8a8274', 'a79f8e'), rows=8, w=(40, 90), moss=0.0):
    E, ID, n = blocks(seed, rows, *w)
    r = R(seed + 2); t = r.random(n + 1)[ID]
    c = mix(col(hexc(base[0])), col(hexc(base[1])), t)
    nz = fbm(8, 4, seed + 3); sp = fbm(32, 2, seed + 4)
    c *= (0.78 + 0.3 * nz + 0.12 * sp)[..., None]
    streak = fbm(16, 3, seed + 5, cy=2)
    c *= (0.92 + 0.12 * streak)[..., None]
    blk = sstep(1.0, 3.0, E)
    bevel = np.clip(E / 6, 0, 1)
    h = blk * (0.55 + 0.45 * bevel) + nz * 0.12
    mort = col(hexc('5a554b')) * (0.8 + 0.3 * sp)[..., None]
    c = mix(mort, c, blk)
    if moss:
        cav = 1 - cavity(h, 4, 2.0)
        m = np.clip(sstep(0.45, 0.75, fbm(4, 4, seed + 6)) * moss + cav * 2 * moss - 0.1, 0, 1)
        c = mix(c, col(hexc('4b5a26')) * (0.7 + 0.5 * sp)[..., None], m)
    return c * cavity(h, 3, 1.4)[..., None], None, h, 0.12, 5.0


def m_plaster():
    a = fbm(4, 5, 50); b = fbm(32, 2, 51)
    c = mix(col(hexc('cfc5ae')), col(hexc('e6dcc4')), a) * (0.94 + 0.08 * b)[..., None]
    grime = sstep(0.55, 0.9, fbm(4, 4, 52, cy=8)) * 0.7
    c *= (1 - grime * 0.22)[..., None]
    chip = sstep(0.9, 0.93, fbm(10, 4, 53)) * 0.8
    c = mix(c, col(hexc('8a7660')) * (0.8 + 0.3 * b)[..., None], chip)
    F1, F2, _ = voronoi(14, 54, warpamt=14)
    crack = sstep(1.0, 0.2, F2 - F1) * sstep(0.7, 0.8, fbm(5, 3, 55))
    c *= (1 - crack * 0.5)[..., None]
    h = a * 0.3 + b * 0.15 - chip * 0.5 - crack * 0.3
    return c, None, h, 0.04, 2.0


def grain(seed, along='v', cells=3, k=40.0, warpamt=8):
    """wood grain lines running along u or v"""
    w = fbm(3, 4, seed)
    if along == 'v':
        g = np.sin((XX + (w - 0.5) * warpamt * 4) / S * 2 * math.pi * k + fbm(2, 3, seed + 1) * 6) * 0.5 + 0.5
    else:
        g = np.sin((YY + (w - 0.5) * warpamt * 4) / S * 2 * math.pi * k + fbm(2, 3, seed + 1) * 6) * 0.5 + 0.5
    return g.astype(np.float32)


def m_timber():
    g = grain(60, 'v', k=30, warpamt=3)
    fine = fbm(32, 2, 61, cy=4) if True else None
    fine = norm(vnoise(64, 6, 62) * 0.6 + vnoise(128, 12, 63) * 0.4)
    c = mix(col(hexc('3b2a1c')), col(hexc('5c4430')), g * 0.6 + fine * 0.4)
    crack = sstep(0.06, 0.0, np.abs(vnoise(10, 1, 64) - 0.5)) * sstep(0.5, 0.7, fbm(2, 3, 65, cy=4))
    c *= (1 - crack * 0.6)[..., None] * (0.85 + 0.25 * fbm(4, 3, 66))[..., None]
    h = g * 0.25 + fine * 0.3 - crack * 0.5
    return c, None, h, 0.12, 4.0


def m_planks(seed=70, tone=('6e4f32', '8f6a45'), rows=8):
    r = R(seed); rh = S / rows
    row = np.floor(YY / rh).astype(int); yin = YY - row * rh
    tints = r.random(rows * 4)
    joints = [r.random() * S for _ in range(rows)]
    seg = ((XX - np.array(joints)[row]) % S > S * 0.55).astype(int)
    t = tints[row * 2 + seg]
    g = grain(seed + 1, 'u', k=18)
    fine = norm(vnoise(6, 64, seed + 2) * 0.6 + vnoise(12, 128, seed + 3) * 0.4)
    c = mix(col(hexc(tone[0])), col(hexc(tone[1])), t * 0.6 + g * 0.25 + fine * 0.15)
    gap = sstep(1.6, 0.4, np.minimum(yin, rh - 1 - yin))
    jx = (XX - np.array(joints)[row]) % (S * 0.55)
    joint = sstep(1.5, 0.3, np.minimum(np.abs(((XX - np.array(joints)[row]) % S)), np.abs(((XX - np.array(joints)[row]) % S) - S * 0.55)))
    gap = np.maximum(gap, joint)
    nails = np.zeros((S, S), np.float32)
    for ri in range(rows):
        for jx0 in (joints[ri] + 5, joints[ri] - 5, joints[ri] + S * 0.55 + 5, joints[ri] + S * 0.55 - 5):
            for yy in (ri * rh + rh * 0.3, ri * rh + rh * 0.7):
                d = np.hypot(((XX - jx0 + S / 2) % S) - S / 2, YY - yy); nails = np.maximum(nails, sstep(1.8, 0.8, d))
    c = mix(c, col(hexc('1e140c')), gap)
    c = mix(c, col(hexc('2a2a2a')), nails)
    h = (1 - gap) * (0.6 + g * 0.15 + fine * 0.15) + nails * 0.2
    return c * (0.9 + 0.15 * fbm(5, 3, seed + 4))[..., None], None, h, 0.1, 3.0


def m_thatch():
    s, cx = surf(); r = R(80)
    cx.set_source_rgb(0.25, 0.2, 0.13); cx.paint()
    rows = 10; rh = S / rows
    for ri in range(rows):
        y0 = ri * rh
        for i in range(520):
            x = r.random() * S; L = rh * (1.25 + r.random() * 0.4); ang = (r.random() - 0.5) * 0.25
            g = r.random(); k = 0.7 + 0.5 * r.random()
            rgb = ((0.55 + 0.25 * g) * k, (0.45 + 0.2 * g) * k, (0.25 + 0.1 * g) * k)
            if r.random() < 0.25: rgb = (rgb[0] * 0.65, rgb[1] * 0.68, rgb[2] * 0.7)
            w = 0.7 + r.random() * 0.9
            def f(px, py):
                cx.set_source_rgba(*rgb, 1); cx.set_line_width(w); cx.move_to(px, py); cx.line_to(px + math.sin(ang) * L, py + math.cos(ang) * L); cx.stroke()
            tiled(f, x, y0 - rh * 0.25, 30)
    rgb, _ = surf_rgba(s)
    rowi = YY - np.floor(YY / rh) * rh
    shade = 0.6 + 0.4 * sstep(0, rh * 0.5, rowi)
    gray = fbm(3, 4, 81)
    rgb = mix(rgb, col([0.42, 0.4, 0.36]) * rgb.mean(2, keepdims=True) * 2.0, sstep(0.5, 0.9, gray) * 0.5)
    lum = rgb.mean(2)
    h = (rowi / rh) * 0.6 + lum * 0.5
    return rgb * shade[..., None], None, h, 0.05, 3.0


def m_tiles(seed=90, base=('8e3f22', 'b25a32'), rows=8, cols=8):
    r = R(seed); rh = S / rows; cw = S / cols
    row = np.floor(YY / rh).astype(int); off = (row % 2) * cw * 0.5
    xx = (XX + off) % S; ci = np.floor(xx / cw).astype(int)
    u = (xx - ci * cw) / cw; v = (YY - row * rh) / rh
    prof = np.sin(u * math.pi) ** 0.6
    t = r.random(rows * cols)[(row * cols + ci) % (rows * cols)]
    c = mix(col(hexc(base[0])), col(hexc(base[1])), t)
    c = mix(c, col(hexc('5b5a48')), sstep(0.62, 0.85, fbm(4, 4, seed + 1)) * 0.6)  # lichen / soot
    c *= (0.62 + 0.45 * prof)[..., None] * (0.88 + 0.2 * fbm(16, 3, seed + 2))[..., None]
    lap = sstep(0.0, 0.22, v)  # the row above casts shade on the top of each row
    c *= (0.55 + 0.45 * lap)[..., None]
    edge = sstep(0.04, 0.0, np.minimum(u, 1 - u)) * 0.6
    c *= (1 - edge)[..., None]
    h = prof * 0.45 + v * 0.45
    return c, None, h, 0.25, 4.0


def m_bark():
    rid = vnoise(14, 3, 100) * 0.6 + vnoise(28, 5, 106) * 0.4
    rid = warp(rid, fbm(2, 3, 101), fbm(2, 3, 102), 3)
    ridge = 1 - np.abs(rid - 0.5) * 2
    plate = sstep(0.35, 0.75, ridge)
    c = mix(col(hexc('2a221b')), col(hexc('6e6253')), plate)
    c *= (0.8 + 0.3 * norm(vnoise(32, 8, 103)))[..., None]
    lich = sstep(0.78, 0.86, fbm(5, 4, 104)) * plate
    c = mix(c, col(hexc('7b866a')), lich * 0.5)
    h = plate * 0.8 + vnoise(64, 16, 105) * 0.2
    return c * cavity(h, 2, 1.0)[..., None], None, h, 0.04, 6.0


def m_hay():
    s, cx = surf(); r = R(110)
    cx.set_source_rgb(0.42, 0.33, 0.14); cx.paint()
    for i in range(2600):
        x, y = r.random() * S, r.random() * S; L = 10 + r.random() * 26; a = r.random() * 6.283
        g = r.random(); k = 0.75 + 0.45 * r.random()
        rgb = ((0.78 + 0.15 * g) * k, (0.64 + 0.15 * g) * k, (0.3 + 0.12 * g) * k)
        w = 0.6 + r.random() * 1.0
        tiled(lambda px, py: (cx.set_source_rgba(*rgb, 1), cx.set_line_width(w), cx.move_to(px, py), cx.line_to(px + math.cos(a) * L, py + math.sin(a) * L), cx.stroke()), x, y, 40)
    rgb, _ = surf_rgba(s)
    lum = rgb.mean(2)
    return rgb, None, lum, 0.05, 3.0


def m_rock(seed=120):
    a = fbm(3, 6, seed); b = fbm(8, 4, seed + 1)
    strata = np.sin((YY + (a - 0.5) * 60) / S * 2 * math.pi * 6) * 0.5 + 0.5
    F1, F2, _ = voronoi(18, seed + 2, warpamt=18)
    crack = sstep(1.8, 0.4, F2 - F1)
    c = mix(col(hexc('5f5c56')), col(hexc('9c978d')), a * 0.6 + b * 0.25 + strata * 0.15)
    c *= (1 - crack * 0.55)[..., None]
    lich = sstep(0.7, 0.82, fbm(6, 4, seed + 3))
    c = mix(c, col(hexc('a8a05a')), lich * 0.55)
    c = mix(c, col(hexc('b56a3a')), sstep(0.78, 0.86, fbm(9, 3, seed + 4)) * 0.4)
    h = a * 0.55 + b * 0.25 + strata * 0.1 - crack * 0.35
    return c * cavity(h, 4, 1.5)[..., None], None, h, 0.1, 6.0


def m_white():
    a = fbm(4, 4, 130); b = fbm(32, 2, 131)
    c = col([0.9, 0.9, 0.88]) * (0.92 + 0.08 * a + 0.04 * b)[..., None]
    return c, None, a * 0.3 + b * 0.2, 0.08, 1.5


def leaf_card(seed, n, palette, shape='oval', size=(6, 11), twig=True, cluster=0.42):
    s, cx = surf(); r = R(seed)
    if twig:
        cx.set_line_cap(cairo.LINE_CAP_ROUND)
        for k in range(5):
            a = -math.pi / 2 + (r.random() - 0.5) * 2.2
            cx.set_source_rgba(0.24, 0.17, 0.11, 1); cx.set_line_width(2.4 - k * 0.25)
            cx.move_to(S / 2, S * 0.92); cx.curve_to(S / 2, S * 0.7, S / 2 + math.cos(a) * S * 0.2, S / 2 + math.sin(a) * S * 0.15, S / 2 + math.cos(a) * S * 0.36, S / 2 + math.sin(a) * S * 0.36); cx.stroke()
    subs = [(S / 2 + (r.random() - 0.5) * S * 0.36, S * 0.46 + (r.random() - 0.5) * S * 0.34, S * cluster * (0.45 + r.random() * 0.25)) for _ in range(6)]
    for i in range(n):
        # leaves gather in a few overlapping sprays, leaving ragged gaps
        sx, sy, srad = subs[int(r.random() * len(subs))]
        rr = srad * math.sqrt(r.random()); th = r.random() * 6.283
        x, y = sx + math.cos(th) * rr, sy + math.sin(th) * rr * 0.9
        L = size[0] + r.random() * (size[1] - size[0]); a = r.random() * 6.283
        depth = min(1.0, rr / srad)
        g = r.random(); k = 0.55 + 0.45 * depth + 0.15 * r.random()
        pc = palette[int(r.random() * len(palette))]
        rgb = (pc[0] * k, pc[1] * k, pc[2] * k)
        cx.save(); cx.translate(x, y); cx.rotate(a)
        if shape == 'oval':
            cx.move_to(-L, 0); cx.curve_to(-L * 0.4, -L * 0.5, L * 0.4, -L * 0.5, L, 0); cx.curve_to(L * 0.4, L * 0.5, -L * 0.4, L * 0.5, -L, 0)
        else:  # broad, round leaves
            cx.scale(1, 0.75); cx.arc(0, 0, L * 0.75, 0, 6.3)
        gr = cairo.LinearGradient(0, -L * 0.5, 0, L * 0.5)
        gr.add_color_stop_rgba(0, min(1, rgb[0] * 1.25), min(1, rgb[1] * 1.25), min(1, rgb[2] * 1.2), 1); gr.add_color_stop_rgba(1, rgb[0] * 0.75, rgb[1] * 0.75, rgb[2] * 0.75, 1)
        cx.set_source(gr); cx.fill()
        cx.set_source_rgba(rgb[0] * 0.6, rgb[1] * 0.6, rgb[2] * 0.6, 0.6); cx.set_line_width(0.6); cx.move_to(-L * 0.9, 0); cx.line_to(L * 0.9, 0); cx.stroke()
        cx.restore()
    rgb, al = surf_rgba(s)
    rgb = dilate_rgb(rgb, al)
    h = al * (0.5 + 0.5 * rgb.mean(2))
    return rgb, al, h, 0.18, 3.0


def m_pine():
    s, cx = surf(); r = R(150); cx.set_line_cap(cairo.LINE_CAP_ROUND)
    def branch(x0, y0, x1, y1, w, depth):
        cx.set_source_rgba(0.22, 0.16, 0.1, 1); cx.set_line_width(w); cx.move_to(x0, y0); cx.line_to(x1, y1); cx.stroke()
        L = math.hypot(x1 - x0, y1 - y0); ux, uy = (x1 - x0) / L, (y1 - y0) / L
        for i in range(int(L / 1.6)):
            t = i / (L / 1.6); px, py = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
            for sgn in (-1, 1):
                a = math.atan2(uy, ux) + sgn * (0.6 + r.random() * 0.5); nl = (11 + r.random() * 7) * (1 - t * 0.4)
                g = r.random(); k = 0.6 + 0.5 * r.random()
                cx.set_source_rgba((0.1 + 0.08 * g) * k, (0.22 + 0.12 * g) * k, (0.12 + 0.06 * g) * k, 1); cx.set_line_width(1.1)
                cx.move_to(px, py); cx.line_to(px + math.cos(a) * nl, py + math.sin(a) * nl); cx.stroke()
        if depth:
            for t in (0.12, 0.24, 0.36, 0.48, 0.6, 0.72):
                px, py = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
                for sgn in (-1, 1):
                    a = math.atan2(uy, ux) + sgn * (0.95 + r.random() * 0.2); bl = L * (0.5 - t * 0.5)
                    branch(px, py, px + math.cos(a) * bl, py + math.sin(a) * bl, w * 0.6, depth - 1)
    branch(S * 0.5, S * 0.97, S * 0.5, S * 0.06, 2.6, 1)
    rgb, al = surf_rgba(s)
    rgb = dilate_rgb(rgb, al)
    return rgb, al, al * 0.8, 0.15, 3.0


def m_cloth():
    stripe = (np.floor(XX / 32) % 2).astype(np.float32)
    weave = (np.sin(XX * math.pi) * np.sin(YY * math.pi)) * 0.5 + 0.5
    c = mix(col(hexc('d8ccaa')), col(hexc('9a2c22')), stripe)
    c *= (0.88 + 0.12 * weave)[..., None] * (0.85 + 0.2 * fbm(4, 4, 160))[..., None]
    c *= (1 - sstep(0.6, 0.9, fbm(3, 4, 161)) * 0.25)[..., None]
    return c, None, weave * 0.3, 0.05, 2.0


def m_bladecard(seed=170, palette=((0.27, 0.38, 0.13), (0.34, 0.45, 0.16), (0.42, 0.48, 0.2), (0.22, 0.33, 0.11)), n=62, dry=0.12, tall=0.92):
    s, cx = surf(); r = R(seed)
    for i in range(n):
        x0 = S * (0.08 + 0.84 * r.random()); h = S * tall * (0.45 + 0.55 * r.random()); lean = (r.random() - 0.5) * S * 0.35
        w = 1.5 + r.random() * 2.0
        pc = palette[int(r.random() * len(palette))] if r.random() > dry else (0.62, 0.56, 0.32)
        k = 0.75 + 0.4 * r.random()
        gr = cairo.LinearGradient(0, S, 0, S - h)
        gr.add_color_stop_rgba(0, pc[0] * k * 0.6, pc[1] * k * 0.66, pc[2] * k * 0.55, 1); gr.add_color_stop_rgba(1, min(1, pc[0] * k * 1.25), min(1, pc[1] * k * 1.2), min(1, pc[2] * k * 1.15), 1)
        cx.set_source(gr)
        tx, ty = x0 + lean, S - h
        cx.move_to(x0 - w / 2, S); cx.curve_to(x0 - w / 2, S - h * 0.5, x0 + lean * 0.6 - w * 0.2, S - h * 0.8, tx, ty)
        cx.curve_to(x0 + lean * 0.6 + w * 0.2, S - h * 0.8, x0 + w / 2, S - h * 0.5, x0 + w / 2, S); cx.close_path(); cx.fill()
    rgb, al = surf_rgba(s)
    rgb = dilate_rgb(rgb, al)
    return rgb, al, al * (YY / S), 0.12, 2.0


def m_brick():
    rows = 16; rh = S / rows; bw = 64
    row = np.floor(YY / rh).astype(int); off = (row % 2) * bw / 2
    xx = (XX + off) % S; bi = np.floor(xx / bw).astype(int)
    u = xx - bi * bw; v = YY - row * rh
    E = np.minimum(np.minimum(u, bw - 1 - u), np.minimum(v, rh - 1 - v)) + (fbm(8, 3, 181) - 0.5) * 2.5
    r = R(180); t = r.random(rows * 4)[(row * 4 + bi) % (rows * 4)]
    c = mix(col(hexc('7a3a26')), col(hexc('a85a3a')), t)
    c = mix(c, col(hexc('4a2a20')), (t > 0.88) * 0.7)
    c *= (0.85 + 0.25 * fbm(16, 3, 182))[..., None]
    brick = sstep(1.0, 2.2, E)
    c = mix(col(hexc('9a9080')) * (0.8 + 0.3 * fbm(32, 2, 183))[..., None], c, brick)
    h = brick * (0.6 + 0.4 * np.clip(E / 4, 0, 1)) + fbm(32, 2, 184) * 0.1
    return c * cavity(h, 2, 1.2)[..., None], None, h, 0.08, 4.0


def m_slate():
    rows = 9; rh = S / rows; r = R(190)
    row = np.floor(YY / rh).astype(int); v = (YY - row * rh) / rh
    off = (row % 2) * 16; xx = (XX + off) % S; cw = 32; ci = np.floor(xx / cw).astype(int); u = (xx - ci * cw) / cw
    t = r.random(rows * 8)[(row * 8 + ci) % (rows * 8)]
    c = mix(col(hexc('3a4048')), col(hexc('5a6068')), t) * (0.85 + 0.25 * fbm(16, 3, 191))[..., None]
    lap = sstep(0.0, 0.18, v + (fbm(16, 2, 192) - 0.5) * 0.1)
    c *= (0.5 + 0.5 * lap)[..., None]
    edge = sstep(0.05, 0.0, np.minimum(u, 1 - u)) * 0.5
    c *= (1 - edge)[..., None]
    h = v * 0.6 + t * 0.1
    return c, None, h, 0.45, 4.0


def m_mud():
    c, _, h, g, k = m_dirt(200, '5c4630', 40)
    rut = np.exp(-((XX / S - 0.27) / 0.07) ** 2) + np.exp(-((XX / S - 0.77) / 0.07) ** 2)
    rut = np.clip(rut * (0.7 + 0.5 * fbm(2, 3, 201, cy=6)), 0, 1)
    c = c * (1 - rut * 0.3)[..., None]
    h = h - rut * 0.35
    gloss = 0.04 + rut * sstep(0.7, 0.85, fbm(3, 3, 202, cy=4)) * 0.12
    return c, None, h, gloss, 4.0


def m_metal():
    F1, F2, ID = voronoi(60, 210)
    dent = sstep(0, 14, F1)
    c = col(hexc('4a4c50')) * (0.85 + 0.3 * fbm(8, 4, 211))[..., None]
    s, cx = surf(); r = R(212)
    for i in range(160):
        x, y = r.random() * S, r.random() * S; a = r.random() * 6.3; L = 8 + r.random() * 40
        tiled(lambda px, py: (cx.set_source_rgba(1, 1, 1, 0.5 * r.random()), cx.set_line_width(0.5), cx.move_to(px, py), cx.line_to(px + math.cos(a) * L, py + math.sin(a) * L), cx.stroke()), x, y, 50)
    sc, sa = surf_rgba(s)
    c = c + sa[..., None] * 0.18
    rust = sstep(0.9, 0.96, fbm(7, 4, 213)) * 0.6
    c = mix(c, col(hexc('6b3a1e')) * (0.7 + 0.4 * fbm(32, 2, 214))[..., None], rust)
    h = dent * 0.4 + rust * fbm(32, 2, 215) * 0.3
    return c, None, h, 0.75 * (1 - rust) + 0.1, 2.0


def m_litter():
    base = m_dirt(220, '3e2e20', 40)[0]
    s, cx = surf(); r = R(221)
    for i in range(1500):
        x, y = r.random() * S, r.random() * S; L = 3 + r.random() * 5; a = r.random() * 6.3
        pc = [(0.36, 0.25, 0.14), (0.42, 0.32, 0.18), (0.3, 0.2, 0.11), (0.38, 0.36, 0.2), (0.26, 0.26, 0.14)][int(r.random() * 5)]
        k = 0.6 + 0.6 * r.random()
        def f(px, py):
            cx.save(); cx.translate(px, py); cx.rotate(a); cx.scale(1, 0.55); cx.arc(0, 0, L, 0, 6.3); cx.restore()
            cx.set_source_rgba(pc[0] * k, pc[1] * k, pc[2] * k, 1); cx.fill()
        tiled(f, x, y, 12)
    for i in range(60):
        x, y = r.random() * S, r.random() * S; a = r.random() * 6.3; L = 10 + r.random() * 30
        tiled(lambda px, py: (cx.set_source_rgba(0.28, 0.2, 0.12, 1), cx.set_line_width(1.2), cx.move_to(px, py), cx.line_to(px + math.cos(a) * L, py + math.sin(a) * L), cx.stroke()), x, y, 40)
    rgb, al = surf_rgba(s)
    c = mix(base, rgb, al)
    h = al * 0.7 + fbm(8, 3, 222) * 0.3
    return c * cavity(h, 2, 1.0)[..., None], None, h, 0.06, 3.0


def m_gravel():
    F1, F2, ID = voronoi(420, 230, warpamt=2)
    e = F2 - F1; stone = sstep(0.4, 1.6, e); dome = np.sqrt(np.clip(e / 4, 0, 1))
    t = R(231).random(ID.max() + 1)[ID]
    c = mix(col(hexc('6a655c')), col(hexc('aaa294')), t) * (0.7 + 0.4 * dome)[..., None]
    c = mix(col(hexc('3c352c')), c, stone)
    h = dome * stone
    return c, None, h, 0.12, 5.0


def m_sand():
    rip = np.sin((XX + fbm(3, 3, 240) * 50) / S * 2 * math.pi * 12) * 0.5 + 0.5
    c = mix(col(hexc('a08a64')), col(hexc('c8b48a')), fbm(4, 4, 241) * 0.7 + rip * 0.3)
    gr = R(242).random((S, S)) > 0.97
    c[gr] *= 0.6
    return c, None, rip * 0.4 + fbm(16, 3, 243) * 0.2, 0.06, 2.0


def m_flowers():
    s, cx = surf(); r = R(250)
    cols = [(0.95, 0.92, 0.85), (0.98, 0.85, 0.25), (0.72, 0.5, 0.88), (0.9, 0.3, 0.32), (0.55, 0.65, 0.95)]
    for i in range(26):
        x0 = S * (0.1 + 0.8 * r.random()); h = S * (0.35 + 0.5 * r.random()); lean = (r.random() - 0.5) * 40
        cx.set_source_rgba(0.3, 0.45, 0.18, 1); cx.set_line_width(2)
        cx.move_to(x0, S); cx.curve_to(x0, S - h * 0.5, x0 + lean, S - h * 0.8, x0 + lean, S - h); cx.stroke()
        for sgn in (-1, 1):
            cx.save(); cx.translate(x0 + lean * 0.3, S - h * 0.35); cx.rotate(sgn * 0.9); cx.scale(1, 0.35); cx.arc(sgn * 9, 0, 9, 0, 6.3); cx.restore(); cx.set_source_rgba(0.28, 0.42, 0.16, 1); cx.fill()
        pc = cols[int(r.random() * len(cols))]; fx, fy = x0 + lean, S - h; pr = 6 + r.random() * 6
        for p in range(6):
            a = p / 6 * 6.283
            cx.save(); cx.translate(fx + math.cos(a) * pr * 0.6, fy + math.sin(a) * pr * 0.6); cx.rotate(a); cx.scale(1, 0.6); cx.arc(0, 0, pr * 0.6, 0, 6.3); cx.restore()
            cx.set_source_rgba(*pc, 1); cx.fill()
        cx.set_source_rgba(0.95, 0.75, 0.2, 1); cx.arc(fx, fy, pr * 0.3, 0, 6.3); cx.fill()
    rgb, al = surf_rgba(s)
    return dilate_rgb(rgb, al), al, al * 0.6, 0.15, 2.0


def m_fern():
    s, cx = surf(); r = R(260); cx.set_line_cap(cairo.LINE_CAP_ROUND)
    for k in range(7):
        a = -math.pi / 2 + (k - 3) * 0.32 + (r.random() - 0.5) * 0.15; L = S * (0.55 + r.random() * 0.35)
        x0, y0 = S / 2, S * 0.98
        pts = [(x0 + math.cos(a) * L * t + math.cos(a + 1.57) * (t * t) * L * 0.25 * (1 if k > 3 else -1), y0 + math.sin(a) * L * t + (t * t) * L * 0.2) for t in np.linspace(0, 1, 24)]
        cx.set_source_rgba(0.25, 0.35, 0.12, 1); cx.set_line_width(2)
        cx.move_to(*pts[0])
        for p in pts[1:]: cx.line_to(*p)
        cx.stroke()
        for i in range(2, 23):
            px, py = pts[i]; qx, qy = pts[i + 1]; d = math.atan2(qy - py, qx - px); ll = 16 * (1 - i / 24) + 3
            for sgn in (-1, 1):
                g = r.random(); kk = 0.7 + 0.45 * r.random()
                cx.save(); cx.translate(px, py); cx.rotate(d + sgn * 1.2); cx.scale(1, 0.32); cx.arc(ll * 0.5, 0, ll * 0.5, 0, 6.3); cx.restore()
                cx.set_source_rgba((0.22 + 0.1 * g) * kk, (0.4 + 0.12 * g) * kk, (0.13 + 0.05 * g) * kk, 1); cx.fill()
    rgb, al = surf_rgba(s)
    return dilate_rgb(rgb, al), al, al * 0.6, 0.15, 2.0


def m_shingles():
    r = R(270); rows = 9; rh = S / rows
    row = np.floor(YY / rh).astype(int); v = (YY - row * rh) / rh
    xs = []; c = np.zeros((S, S, 3), np.float32); edge = np.zeros((S, S), np.float32)
    off = (row * 37) % S; xx = (XX + off) % S
    cw = 26; ci = np.floor(xx / cw).astype(int); u = (xx - ci * cw) / cw
    t = r.random(rows * 12)[(row * 12 + ci) % (rows * 12)]
    g = grain(271, 'v', k=30)
    c = mix(col(hexc('5e5040')), col(hexc('7e6c58')), t * 0.6 + g * 0.4)
    c = mix(c, col(hexc('6a6a5e')), sstep(0.55, 0.85, fbm(3, 4, 272)) * 0.6)
    lap = sstep(0.0, 0.2, v)
    c *= (0.5 + 0.5 * lap)[..., None]
    c *= (1 - sstep(0.06, 0.0, np.minimum(u, 1 - u)) * 0.55)[..., None]
    h = v * 0.6 + g * 0.15
    return c, None, h, 0.08, 4.0


def m_darkwood():
    g = grain(280, 'u', k=34, warpamt=4)
    fine = norm(vnoise(8, 96, 281) * 0.5 + vnoise(16, 192, 282) * 0.5)
    c = mix(col(hexc('2b1a10')), col(hexc('4e3220')), g * 0.5 + fine * 0.5)
    return c, None, g * 0.15 + fine * 0.15, 0.35, 2.0


def m_linen():
    w1 = np.sin(XX * math.pi * 0.5) * 0.5 + 0.5; w2 = np.sin(YY * math.pi * 0.5) * 0.5 + 0.5
    weave = np.where((np.floor(XX / 2) + np.floor(YY / 2)) % 2 == 0, w1, w2)
    c = col(hexc('c8bc9e')) * (0.85 + 0.15 * weave)[..., None] * (0.88 + 0.16 * fbm(4, 4, 290))[..., None]
    c *= (1 - sstep(0.7, 0.95, fbm(5, 4, 291)) * 0.1)[..., None]
    return c, None, weave * 0.4, 0.04, 2.0


def m_reeds():
    return m_bladecard(300, ((0.42, 0.45, 0.2), (0.5, 0.48, 0.24), (0.36, 0.4, 0.18)), n=46, dry=0.3, tall=0.98)


LAYERS = [
    ('grass', m_grass), ('dirt', m_dirt), ('cobble', m_cobble), ('stone', m_stone), ('plaster', m_plaster), ('timber', m_timber),
    ('planks', m_planks), ('thatch', m_thatch), ('tiles', m_tiles), ('bark', m_bark), ('hay', m_hay), ('rock', m_rock), ('white', m_white),
    ('leaves', lambda: leaf_card(140, 2200, [(0.3, 0.45, 0.16), (0.36, 0.5, 0.18), (0.25, 0.38, 0.13), (0.42, 0.52, 0.2)], size=(4.5, 8.5), cluster=0.44)),
    ('pine', m_pine), ('cloth', m_cloth),
    ('blades', m_bladecard), ('brick', m_brick), ('slate', m_slate), ('mud', m_mud), ('metal', m_metal),
    ('mossstone', lambda: m_stone(310, ('6e6a60', '8e887a'), 6, (60, 120), moss=0.9)), ('litter', m_litter), ('gravel', m_gravel),
    ('sand', m_sand), ('flowers', m_flowers), ('fern', m_fern),
    ('bushleaf', lambda: leaf_card(320, 900, [(0.22, 0.36, 0.12), (0.28, 0.42, 0.15), (0.2, 0.3, 0.1)], shape='round', size=(7, 12), twig=False, cluster=0.46)),
    ('shingles', m_shingles), ('darkwood', m_darkwood), ('linen', m_linen), ('reeds', m_reeds),
]


def build(out_c, out_n, only=None):
    C = np.zeros((S * 4, S * 8, 4), np.uint8); N = np.zeros((S * 4, S * 8, 4), np.uint8)
    for i, (name, fn) in enumerate(LAYERS):
        rgb, al, h, gloss, k = fn()
        rgb = np.clip(rgb, 0, 1); al = np.ones((S, S), np.float32) if al is None else al
        h = h.astype(np.float32)
        dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5 * k; dr = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5 * k
        n = np.dstack([-dx, dr, np.ones_like(h)]); n /= np.linalg.norm(n, axis=2, keepdims=True)
        g = np.broadcast_to(np.asarray(gloss, np.float32), (S, S))
        y0, x0 = (i // 8) * S, (i % 8) * S
        C[y0:y0 + S, x0:x0 + S, :3] = (rgb * 255 + 0.5).astype(np.uint8); C[y0:y0 + S, x0:x0 + S, 3] = (np.clip(al, 0, 1) * 255 + 0.5).astype(np.uint8)
        N[y0:y0 + S, x0:x0 + S, :3] = ((n * 0.5 + 0.5) * 255 + 0.5).astype(np.uint8); N[y0:y0 + S, x0:x0 + S, 3] = (np.clip(g, 0, 1) * 255 + 0.5).astype(np.uint8)
        print(i, name, flush=True)
    cv2.imwrite(out_c, cv2.cvtColor(C, cv2.COLOR_RGBA2BGRA), [cv2.IMWRITE_PNG_COMPRESSION, 6])
    cv2.imwrite(out_n, cv2.cvtColor(N, cv2.COLOR_RGBA2BGRA), [cv2.IMWRITE_PNG_COMPRESSION, 6])
    print('names', [n for n, _ in LAYERS])


if __name__ == '__main__':
    build('/home/claude/blightwick/tex/mat_c.png', '/home/claude/blightwick/tex/mat_n.png')
