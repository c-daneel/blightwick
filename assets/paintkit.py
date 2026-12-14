"""Small toolkit for stylized, hand-painted-looking tileable textures.

Everything works on float images in 0..1, size S x S, and tiles seamlessly:
noise is made by filtering white noise in the frequency domain (periodic by construction),
cells use a periodic k-d tree, and blurs pad by wrapping.
Shapes get their light from a height field (light from the upper left), then the light is
softly banded so it reads as painted rather than rendered.
"""
import numpy as np, cv2
from scipy.spatial import cKDTree

S = 512


def rng(seed):
    return np.random.default_rng(seed)


def pnoise(seed, freq, ax=1.0, ay=1.0, size=S):
    """Periodic band-limited noise, ~freq features per tile, normalised to mean 0.5, sd ~0.17."""
    r = rng(seed)
    w = r.standard_normal((size, size))
    F = np.fft.fft2(w)
    fy = np.fft.fftfreq(size)[:, None] * size
    fx = np.fft.fftfreq(size)[None, :] * size
    rr = np.sqrt((fx * ax) ** 2 + (fy * ay) ** 2)
    n = np.real(np.fft.ifft2(F * np.exp(-(rr / max(freq, 0.5)) ** 2)))
    n = (n - n.mean()) / (n.std() + 1e-9)
    return np.clip(0.5 + n * 0.17, 0, 1)


def fbm(seed, freq, octaves=4, ax=1.0, ay=1.0, gain=0.5, size=S):
    out = np.zeros((size, size)); amp = 1.0; tot = 0.0
    for o in range(octaves):
        out += (pnoise(seed + o * 101, freq * 2 ** o, ax, ay, size) - 0.5) * amp
        tot += amp; amp *= gain
    return np.clip(0.5 + out / tot * 1.6, 0, 1)


def wblur(img, sigma):
    if sigma <= 0:
        return img
    p = int(sigma * 3) + 2
    pad = [(p, p), (p, p)] + [(0, 0)] * (img.ndim - 2)
    q = np.pad(img, pad, mode='wrap').astype(np.float32)
    q = cv2.GaussianBlur(q, (0, 0), sigma)
    return q[p:-p, p:-p].astype(np.float64)


def grad(H):
    gx = (np.roll(H, -1, 1) - np.roll(H, 1, 1)) * 0.5
    gy = (np.roll(H, -1, 0) - np.roll(H, 1, 0)) * 0.5
    return gx, gy


LIGHT = np.array([-0.55, -0.62, 0.56])  # from the upper left, image y down
LIGHT = LIGHT / np.linalg.norm(LIGHT)


def light(H, strength=6.0):
    """Lambert term of the height field's normal against the fixed light, -1..1."""
    gx, gy = grad(H)
    nx, ny, nz = -gx * strength * S / 64, -gy * strength * S / 64, np.ones_like(H)
    l = np.sqrt(nx * nx + ny * ny + nz * nz)
    return (nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) / l


def cavity(H, sigma=3.0):
    """Positive on ridges, negative in pits."""
    return H - wblur(H, sigma)


def band(x, n=4, soft=0.55):
    """Soft posterise: mixes a stepped version with the smooth one."""
    q = np.floor(x * n + 0.5) / n
    return q * (1 - soft) + x * soft


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def tone(base, L, ao=None, hi=0.0, warm=(1.08, 1.0, 0.86), cool=(0.72, 0.8, 1.0), lo=0.52, top=1.22, bands=4, soft=0.55):
    """Painterly shading: shadow side cooler and darker, lit side warmer.
    base HxWx3, L lit term (-1..1), ao 0..1 multiplier, hi extra highlight 0..1."""
    t = band(np.clip(L * 0.5 + 0.5, 0, 1), bands, soft)
    t = t[..., None]
    shadow = base * np.array(cool) * lo
    litc = base * np.array(warm) * top
    c = shadow * (1 - t) + litc * t
    if ao is not None:
        a = ao[..., None]
        c = c * a + c * np.array(cool) * 0.6 * (1 - a) * 0.0
    if not np.isscalar(hi) or hi:
        h = np.asarray(hi)[..., None] if not np.isscalar(hi) else hi
        c = c + (np.array([1.0, 0.95, 0.8]) - c) * h * 0.55
    return np.clip(c, 0, 1)


def vary(rgb, seed, amt=0.08, freq=6):
    """Low-frequency hue/value wander so big areas don't look flat."""
    n1, n2 = pnoise(seed, freq), pnoise(seed + 7, freq * 0.6)
    k = 1 + (n1[..., None] - 0.5) * amt * 2 * np.array([1.0, 1.0, 1.0])
    k = k * (1 + (n2[..., None] - 0.5) * amt * np.array([1.0, -0.2, -1.0]))
    return np.clip(rgb * k, 0, 1)


def strokes(seed, freq=40, ax=1.0, ay=6.0, amt=0.06):
    """Directional streaks like dry-brush strokes (multiplier around 1)."""
    return 1 + (pnoise(seed, freq, ax, ay) - 0.5) * amt * 6


def hexc(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])


def mixc(a, b, t):
    t = np.asarray(t)
    if t.ndim:
        t = t[..., None]
    return a * (1 - t) + b * t


# ---------- cells ----------
def voronoi(seed, n, jitter=0.9, size=S, aspect=(1.0, 1.0), ky=1.0):
    """Periodic Voronoi over a jittered grid. Returns (id, F1, F2-F1 edge distance) in pixels.
    ky < 1 measures vertical distance shorter, so cells come out taller than wide."""
    r = rng(seed)
    gx, gy = int(round(n * aspect[0])), int(round(n * aspect[1]))
    cx, cy = size / gx, size / gy
    pts = []
    for j in range(gy):
        for i in range(gx):
            pts.append(((i + 0.5 + (r.random() - 0.5) * jitter) * cx, (j + 0.5 + (r.random() - 0.5) * jitter) * cy))
    pts = np.mod(np.array(pts), size) * np.array([1.0, ky])
    box = np.array([size, size * ky])
    tree = cKDTree(pts, boxsize=box)
    yy, xx = np.mgrid[0:size, 0:size]
    q = np.stack([xx.ravel() + 0.5, (yy.ravel() + 0.5) * ky], 1)
    d, idx = tree.query(q, k=2)
    # exact distance to the bisector between the two nearest sites
    p1, p2 = pts[idx[:, 0]], pts[idx[:, 1]]
    dv = p2 - p1; dv = (dv + box / 2) % box - box / 2
    mid = p1 + dv / 2
    rel = q - mid; rel = (rel + box / 2) % box - box / 2
    nrm = dv / (np.linalg.norm(dv, axis=1, keepdims=True) + 1e-9)
    edge = np.abs((rel * nrm).sum(1))
    return idx[:, 0].reshape(size, size), d[:, 0].reshape(size, size), edge.reshape(size, size), len(pts)


def courses(seed, rows, minw, maxw, size=S, jit=0.0, rowjit=0.0, stagger=True):
    """Rows of blocks (bricks, stones, planks). Returns (id, dist-to-edge px, local x 0..1, local y 0..1)."""
    r = rng(seed)
    ids = np.zeros((size, size), int); dist = np.zeros((size, size)); lx = np.zeros((size, size)); ly = np.zeros((size, size))
    # row heights
    hs = np.array([1 + (r.random() - 0.5) * 2 * rowjit for _ in range(rows)]); hs = hs / hs.sum() * size
    y0 = 0.0; k = 0
    xx = np.arange(size)
    for j in range(rows):
        y1 = y0 + hs[j]
        # widths that sum to the tile width
        ws = []
        while sum(ws) < size:
            ws.append(r.uniform(minw, maxw))
        ws = np.array(ws); ws = ws / ws.sum() * size
        off = (r.random() * size) if stagger else 0.0
        edges = np.concatenate([[0], np.cumsum(ws)])
        ya, yb = int(round(y0)), int(round(y1))
        for i in range(len(ws)):
            a, b = edges[i] + off, edges[i + 1] + off
            cols = (np.arange(int(np.floor(a)), int(np.ceil(b)))) % size
            px = np.arange(int(np.floor(a)), int(np.ceil(b))) + 0.5
            fx = np.clip((px - a) / (b - a), 0, 1)
            dx = np.minimum(px - a, b - px)
            for yy in range(ya, yb):
                py = yy + 0.5
                dy = min(py - y0, y1 - py)
                row = yy % size
                ids[row, cols] = k
                dist[row, cols] = np.minimum(dx, dy)
                lx[row, cols] = fx
                ly[row, cols] = (py - y0) / (y1 - y0)
            k += 1
        y0 = y1
    return ids, dist, lx, ly, k


def per_id(ids, n, seed, lo=0.0, hi=1.0):
    r = rng(seed)
    v = r.uniform(lo, hi, n)
    return v[ids]


def dilate_rgb(rgb, alpha, iters=24):
    """Spread colour into transparent pixels so mipmaps don't fringe dark."""
    c = rgb.copy(); a = (alpha > 0.02).astype(np.float32)
    for _ in range(iters):
        num = cv2.blur((c * a[..., None]).astype(np.float32), (3, 3))
        den = cv2.blur(a, (3, 3))
        fill = (a < 0.5) & (den > 0)
        c[fill] = num[fill] / den[fill][..., None]
        a = np.maximum(a, (den > 0).astype(np.float32))
    return c


def pillow(f1, edge, p=2.4, flat=0.55):
    """Rounded cushion per cell: 1 at the site, 0 at the cell border, flat-ish on top."""
    t = np.clip(f1 / (f1 + edge + 1e-6), 0, 1)
    return np.clip(1 - t ** p, 0, 1) ** flat


def wander_lines(img, seed, n, length, width, col, step=4, turn=0.5, branch=0.15, alpha=1.0):
    """Hand-drawn looking cracks: random walks that wrap around the tile."""
    r = rng(seed)
    over = img.copy()
    for _ in range(n):
        x, y = r.uniform(0, S, 2); a = r.uniform(0, 6.283)
        stack = [(x, y, a, length)]
        while stack:
            x, y, a, L = stack.pop()
            while L > 0:
                a += r.uniform(-turn, turn)
                nx, ny = x + math.cos(a) * step, y + math.sin(a) * step
                w = max(1, int(round(width * (0.4 + 0.6 * L / length))))
                for dx in (-S, 0, S):
                    for dy in (-S, 0, S):
                        cv2.line(over, (int(x + dx), int(y + dy)), (int(nx + dx), int(ny + dy)), tuple(col), w, cv2.LINE_AA)
                x, y, L = nx, ny, L - step
                if r.random() < branch * step / length * 4:
                    stack.append((x, y, a + r.choice([-1, 1]) * r.uniform(0.6, 1.2), L * 0.5))
    return img * (1 - alpha) + over * alpha


import math
