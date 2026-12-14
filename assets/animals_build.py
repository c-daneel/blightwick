"""Smooth skinned beasts and birds for Blightwick, sculpted as signed-distance fields from the game's own
proportions (animal_spec.json, extracted from js/animals.js) and checked against real measurements
(brown bear 1.1-1.4 m at the shoulder, cougar 0.53-0.71 m + 0.6-0.9 m tail, bull elk 1.5 m, wild boar 0.8-0.9 m...).
Quadrupeds: root, body, neck, head, jaw, tail, lf/rf/lb/rb (upper legs) and lf2/rf2/lb2/rb2 (below knee / hock).
Birds: root, body, head, wl, wl2, wr, wr2, tail.  Output: blightwick/chars/animals.{json,bin}"""
import sys, os, json, math, subprocess
import numpy as np
sys.path.insert(0, os.path.dirname(__file__))
import charsdf as C
from skimage.measure import marching_cubes
from scipy.ndimage import map_coordinates
from char_build import grid_mesh, to_blender, decimate, mesh_arrays, vertex_normals, vertex_ao, log
import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
subprocess.run(['node', '-e', "const s=require('fs').readFileSync('/home/claude/blightwick/js/animals.js','utf8'); const a=s.indexOf('const SPEC = {'), b=s.indexOf('};', a); const S=eval('('+s.slice(a+13,b+1)+')'); require('fs').writeFileSync('" + HERE + "/animal_spec.json', JSON.stringify(S));"], check=True)
SPEC = json.load(open(os.path.join(HERE, 'animal_spec.json')))
QB = ['root', 'body', 'neck', 'head', 'jaw', 'tail', 'lf', 'rf', 'lb', 'rb', 'lf2', 'rf2', 'lb2', 'rb2']
QPAR = {'body': 'root', 'neck': 'body', 'head': 'neck', 'jaw': 'head', 'tail': 'body', 'lf': 'body', 'rf': 'body', 'lb': 'body', 'rb': 'body', 'lf2': 'lf', 'rf2': 'rf', 'lb2': 'lb', 'rb2': 'rb'}
BB = ['root', 'body', 'head', 'wl', 'wl2', 'wr', 'wr2', 'tail']
BPAR = {'body': 'root', 'head': 'body', 'wl': 'body', 'wl2': 'wl', 'wr': 'body', 'wr2': 'wr', 'tail': 'body'}
ZONES = ['main', 'light', 'dark', 'eye', 'bone', 'beak', 'comb', 'hoof', 'nose', 'mane', 'spot', 'inner', 'pink']
OUT = '/home/claude/blightwick/chars/'
A = lambda *v: np.array(v, np.float32)


def rmat(rx=0.0, ry=0.0, rz=0.0):
    cx, sx, cy, sy, cz, sz = math.cos(rx), math.sin(rx), math.cos(ry), math.sin(ry), math.cos(rz), math.sin(rz)
    Rx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]]); Ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]); Rz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return (Rz @ Ry @ Rx).astype(np.float32)


def ell(c, r, rot=None):
    c = np.asarray(c, np.float32); R = rmat(*rot) if rot else None
    def f(Q):
        q = Q - c
        if R is not None: q = q @ R
        return C.sd_ellipsoid(q, (0, 0, 0), r)
    return f
cone = lambda a, b, r1, r2: (lambda Q: C.sd_round_cone(Q, a, b, r1, r2))
sph = lambda c, r: (lambda Q: C.sd_sphere(Q, c, r))
rbox = lambda c, h, r: (lambda Q: C.sd_round_box(Q, c, h, r))


def band_mesh(sdf, lo, hi, step, sub=4, band=2.5, slab=16):
    """marching cubes on a fine grid, evaluating the exact field only in a band around the surface found on a coarse grid"""
    c = step * sub; k = math.ceil(hi[0] / c); lo = np.array((-k * c, lo[1], lo[2]), np.float32); hi = np.array((k * c, hi[1], hi[2]), np.float32)  # symmetric in x
    m = [int(math.ceil((hi[i] - lo[i]) / c)) + 1 for i in range(3)]
    co = np.empty(m, np.float32); xs = lo[0] + np.arange(m[0]) * c; zs = lo[2] + np.arange(m[2]) * c
    for j in range(m[1]):
        X, Z = np.meshgrid(xs, zs, indexing='ij'); P = np.stack([X.ravel(), np.full(X.size, lo[1] + j * c), Z.ravel()], 1).astype(np.float32)
        co[:, j, :] = sdf(P).reshape(m[0], m[2])
    n = [(k - 1) * sub + 1 for k in m]; vol = np.empty(n, np.float32)
    fx = np.arange(n[0]) / sub; fz = np.arange(n[2]) / sub; ev = 0
    for j0 in range(0, n[1], slab):
        j1 = min(n[1], j0 + slab); fy = np.arange(j0, j1) / sub
        X, Y, Z = np.meshgrid(fx, fy, fz, indexing='ij')
        d = map_coordinates(co, [X.ravel(), Y.ravel(), Z.ravel()], order=1, mode='nearest').astype(np.float32)
        near = np.abs(d) < band * c
        if near.any():
            P = np.stack([X.ravel()[near] * c + lo[0], Y.ravel()[near] * c + lo[1], Z.ravel()[near] * c + lo[2]], 1).astype(np.float32)
            d[near] = sdf(P); ev += len(P)
        vol[:, j0:j1, :] = d.reshape(n[0], j1 - j0, n[2])
    v, f, _, _ = marching_cubes(vol, 0.0, spacing=(step, step, step))
    log('  band grid', n, 'evaluated', ev, 'of', int(np.prod(n)))
    return (v + lo).astype(np.float32), f.astype(np.int64)


# ======================= quadrupeds =======================
def bone_pos(S):
    bw, bh, bl = S['body']; h = S['h']; top = h + bh * 0.25; front = bl / 2 - 0.04
    nl, nt = S['neck'][0], S['neck'][1]; t = S['leg'][1]; hx = bw / 2 - t / 2 - 0.02; legY = h - bh * 0.3
    l2 = S.get('legs2'); zf = 0.02 if l2 else bl * 0.36; zb = -0.02 if l2 else -bl * 0.36
    hb = A(0, top + math.cos(nt) * nl, front + math.sin(nt) * nl); hh, hl = S['head'][1], S['head'][2]
    bp = dict(root=A(0, 0, 0), body=A(0, h, 0), neck=A(0, top, front), head=hb, jaw=hb + A(0, -hh * 0.2, hl * 0.16), tail=A(0, h + bh * 0.25, -bl / 2),
              lf=A(hx, legY, zf), rf=A(-hx, legY, zf), lb=A(hx, legY, zb), rb=A(-hx, legY, zb))
    kf, kb = legY * 0.44, legY * 0.4
    hock = 0.0 if S.get('paws') and S.get('roundEars') and not S.get('cat') else legY * 0.1  # bears stand flat-footed
    bp.update(lf2=A(hx, kf, zf + 0.01), rf2=A(-hx, kf, zf + 0.01), lb2=A(hx, kb, zb - hock), rb2=A(-hx, kb, zb - hock))
    return bp


def quad_prims(kind, S, bp, doe=False):
    bw, bh, bl = S['body']; h = S['h']; nl, nt, nw = S['neck']; hw, hh, hl = S['head']; L, t = S['leg']
    sz = max(bl, h); P = []
    add = lambda bone, zone, k, fn: P.append((bone, zone, k, fn))
    # ---------------- torso ----------------
    if S.get('wool'):
        wn = lambda Q: 0.016 * (np.sin(Q[:, 0] * 70) * np.sin(Q[:, 1] * 64) * np.sin(Q[:, 2] * 67)) + 0.008 * np.sin(Q[:, 0] * 150 + Q[:, 2] * 130)
        add('body', 'main', 0, lambda Q: C.sd_ellipsoid(Q, (0, h + 0.01, 0), (bw * 0.5, bh * 0.5, bl * 0.52)) - wn(Q))
    else:
        add('body', 'main', 0, ell((0, h, -bl * 0.02), (bw * 0.46, bh * 0.43, bl * 0.44)))
        add('body', 'main', 0.06 * sz, ell((0, h - bh * 0.04, bl * 0.27), (bw * 0.44, bh * 0.48, bl * 0.22)))            # chest / brisket
        add('body', 'main', 0.05 * sz, ell((0, h + bh * 0.16, bl * 0.24), (bw * 0.36, bh * 0.36, bl * 0.2)))            # withers
        if kind == 'boar': add('body', 'main', 0.06 * sz, ell((0, h - bh * 0.02, -bl * 0.3), (bw * 0.36, bh * 0.36, bl * 0.18)))   # narrow hindquarters
        elif kind == 'bear': add('body', 'main', 0.08 * sz, ell((0, h - bh * 0.02, -bl * 0.3), (bw * 0.46, bh * 0.38, bl * 0.2)))
        else: add('body', 'main', 0.06 * sz, ell((0, h + bh * 0.08, -bl * 0.3), (bw * 0.47, bh * 0.42, bl * 0.21)))           # rump
        if S.get('hump'): add('body', 'main', 0.1 * sz, ell((0, h + bh * 0.3, bl * 0.16), (bw * 0.4, bh * 0.3, bl * 0.22)))
        if kind == 'boar': add('body', 'main', 0.07 * sz, ell((0, h + bh * 0.2, bl * 0.22), (bw * 0.42, bh * 0.36, bl * 0.24)))
        if S.get('cat') or kind in ('wolf', 'fox'): add('body', 'main', 0.04, ell((0, h - bh * 0.06, -bl * 0.08), (bw * 0.38, bh * 0.34, bl * 0.3)))   # tuck-up
        belly = 'light' if kind in ('deer', 'wolf', 'fox', 'lion', 'rabbit', 'goat', 'bear', 'elk') else 'main'
        if kind not in ('chicken', 'badger'): add('body', belly, 0.05 * sz, ell((0, h - bh * 0.24, -bl * 0.02), (bw * 0.36, bh * 0.24, bl * 0.33)))
        if kind == 'badger': add('body', 'dark', 0.05 * sz, ell((0, h - bh * 0.22, 0), (bw * 0.42, bh * 0.25, bl * 0.4)))
        if S.get('rump'): add('body', 'light', 0.03 * sz, ell((0, h + bh * 0.1, -bl * 0.47), (bw * 0.32, bh * 0.3, bl * 0.06)))
        if S.get('udder') and not doe: add('body', 'pink', 0.03, sph((0, h - bh * 0.46, -bl * 0.22), bw * 0.13))
    if S.get('bristle'):
        add('body', 'mane', 0.04, ell((0, h + bh * 0.42, bl * 0.18), (0.035, bh * 0.16, bl * 0.3)))
        add('neck', 'mane', 0.03, ell(bp['neck'] + A(0, S['neck'][2] * 0.55, -0.02), (0.03, 0.06, 0.12)))
    if S.get('wings'):
        for s in (1, -1): add('body', 'main', 0.02, ell((s * bw * 0.46, h + 0.02, -0.03), (0.035, bh * 0.36, bl * 0.42), (0.15, 0, s * 0.1)))
    # ---------------- neck ----------------
    nb, hb = bp['neck'], bp['head']
    base = nb + A(0, -nw * 0.3, -nw * 0.35)
    if S.get('wool'):
        add('neck', 'main', 0.05 * sz, lambda Q: C.sd_round_cone(Q, base, hb + A(0, -0.02, -0.02), nw * 0.7, nw * 0.5) - 0.01 * np.sin(Q[:, 1] * 90) * np.sin(Q[:, 0] * 80))
    else:
        nk = {'horse': 1.4, 'elk': 1.2, 'cow': 1.1, 'deer': 1.1}.get(kind, 1.0)
        add('neck', 'dark' if S.get('neckDark') else 'main', 0.05 * sz, cone(base, hb + A(0, -hh * 0.1, -hl * 0.02), nw * 0.6 * nk, nw * 0.42 * nk))
        if kind == 'horse': add('neck', 'main', 0.06, cone(base + A(0, nw * 0.25, -nw * 0.2), hb + A(0, hh * 0.15, -hl * 0.1), nw * 0.55, nw * 0.35))   # crest
        add('neck', 'light' if kind in ('fox', 'lion', 'wolf', 'goat') else ('dark' if S.get('neckDark') else 'main'), 0.04 * sz,
            cone(base + A(0, -nw * 0.15, nw * 0.25), hb + A(0, -hh * 0.35, hl * 0.05), nw * 0.42, nw * 0.3))           # throat
    if S.get('mane'):
        add('neck', 'mane', 0.02, cone(nb + A(0, nw * 0.45, -0.08), hb + A(0, hh * 0.4, -0.06), 0.045, 0.032))
        add('head', 'mane', 0.01, ell(hb + A(0, hh * 0.52, hl * 0.12), (0.03, 0.025, 0.05)))                          # forelock
    if S.get('ruff'): add('neck', 'main', 0.05, cone(base + A(0, nw * 0.1, nw * 0.1), hb + A(0, -hh * 0.2, -hl * 0.1), nw * 0.62, nw * 0.5))
    if S.get('neckDark') and S.get('palmate'): add('neck', 'dark', 0.04, cone(base + A(0, -nw * 0.3, nw * 0.3), hb + A(0, -hh * 0.5, 0), nw * 0.5, nw * 0.35))   # dewlap / mane
    # ---------------- head ----------------
    hz = 'dark' if S.get('darkHead') else 'main'
    if kind == 'badger': hz = 'light'
    up = A(0, 1, 0)
    snout_len = {'horse': 0.95, 'deer': 0.86, 'elk': 0.9, 'cow': 0.8, 'wolf': 0.92, 'fox': 0.95, 'boar': 0.96, 'pig': 0.8, 'goat': 0.86, 'sheep': 0.82, 'bear': 0.8, 'lion': 0.62, 'badger': 0.92, 'rabbit': 0.6}.get(kind, 0.8)
    cran = hb + A(0, hh * 0.12, hl * 0.12)
    add('head', hz, 0.04 * sz, ell(cran, (hw * 0.5, hh * 0.46, hl * 0.3)))
    tip = hb + A(0, -hh * (0.1 if S.get('cat') else 0.2), hl * snout_len)
    if kind != 'chicken':
        r_tip = hh * (0.32 if S.get('pigSnout') else 0.27 if kind in ('horse', 'cow', 'bear', 'elk') else 0.2)
        add('head', hz, 0.03 * sz, cone(hb + A(0, hh * 0.02, hl * 0.3), tip, hh * 0.38, r_tip))
        for s in (1, -1):
            add('head', hz, 0.02 * sz, sph(hb + A(s * hw * 0.28, -hh * 0.12, hl * 0.26), hh * 0.26))   # cheeks
            if kind in ('horse', 'elk', 'deer', 'cow'): add('head', hz, 0.03 * sz, sph(hb + A(s * hw * 0.26, -hh * 0.2, hl * 0.1), hh * 0.38))   # jowls
        add('head', hz, 0.012, cone(hb + A(-hw * 0.3, hh * 0.32, hl * 0.32), hb + A(hw * 0.3, hh * 0.32, hl * 0.32), hh * 0.09, hh * 0.09))  # brow
        nz = 'pink' if kind == 'pig' else 'nose'
        if kind in ('deer', 'horse', 'cow', 'wolf', 'fox', 'boar', 'goat', 'sheep', 'bear', 'lion', 'elk', 'badger', 'rabbit'):
            add('head', nz, 0.012, sph(tip + A(0, hh * 0.02, hh * 0.06), r_tip * 0.75))
        if S.get('pigSnout'): add('head', nz, 0.008, cone(tip, tip + A(0, 0, 0.035), r_tip * 0.9, r_tip * 0.9))
        if kind == 'lion' or kind == 'bear' or kind == 'badger': add('head', 'light', 0.01, sph(hb + A(0, -hh * 0.18, hl * 0.55), hh * 0.22))       # pale muzzle
    for s in (1, -1):
        ey = hb + A(s * hw * 0.4, hh * 0.17, hl * (0.4 if not S.get('cat') else 0.46))
        add('head', 'eye', 0.004, sph(ey, max(0.011, hw * 0.1)))
        if S.get('ears') and not S.get('roundEars'):
            ear = hb + A(s * hw * 0.42, hh * 0.56, hl * 0.06)
            if kind == 'pig': add('head', hz, 0.01, ell(ear + A(0, -0.02, 0.06), (hw * 0.2, hh * 0.08, hw * 0.24), (0.6, 0, s * 0.5)))
            elif kind in ('sheep', 'goat', 'cow'): add('head', hz, 0.01, ell(hb + A(s * hw * 0.55, hh * 0.25, hl * 0.06), (hw * 0.28, hh * 0.08, hw * 0.12), (0, 0, s * 0.25)))
            else:
                es = {'deer': 1.45, 'elk': 1.2, 'fox': 1.35, 'wolf': 1.1, 'horse': 1.0, 'boar': 0.9}.get(kind, 1.0); er = (-0.25, 0, -s * (0.75 if kind in ('deer', 'elk') else 0.28))
                if kind in ('deer', 'elk'): ear = ear + A(s * hw * 0.12, -hh * 0.1, 0)
                add('head', hz, 0.01, ell(ear, (hw * 0.13 * es, hh * 0.38 * es, hw * 0.07), er))
                add('head', 'inner', 0.004, ell(ear + A(0, 0, hw * 0.05), (hw * 0.08 * es, hh * 0.26 * es, hw * 0.035), er))
        if S.get('roundEars'):
            add('head', 'dark' if kind != 'badger' else 'light', 0.008, ell(hb + A(s * hw * 0.42, hh * 0.5, hl * 0.0), (hw * 0.14, hh * 0.18, hw * 0.08), (0, 0, -s * 0.2)))
        if S.get('longEars'):
            add('head', 'main', 0.01, ell(hb + A(s * hw * 0.24, hh * 0.5 + 0.075, -0.01), (0.022, 0.085, 0.03), (-0.3, 0, -s * 0.15)))
            add('head', 'dark', 0.004, ell(hb + A(s * hw * 0.24 + s * 0.01, hh * 0.5 + 0.15, -0.035), (0.02, 0.02, 0.026), (-0.3, 0, -s * 0.15)))
        if S.get('horns'): add('head', 'bone', 0.012, cone(hb + A(s * hw * 0.3, hh * 0.45, hl * 0.12), hb + A(s * hw * 0.95, hh * 0.85, hl * 0.18), 0.03, 0.008))
        if S.get('goatHorns'):
            p0 = hb + A(s * hw * 0.18, hh * 0.5, hl * 0.12)
            pts = [p0 + A(s * 0.02 * i, 0.05 * i - 0.004 * i * i, -0.04 * i) for i in range(5)]
            for i in range(4): add('head', 'bone', 0.008, cone(pts[i], pts[i + 1], 0.022 - i * 0.004, 0.018 - i * 0.004))
        if S.get('tusks'): add('head', 'bone', 0.006, cone(tip + A(s * hw * 0.22, -hh * 0.06, -0.06), tip + A(s * hw * 0.34, hh * 0.22, -0.01), 0.018, 0.005))
        if S.get('antlers') and not doe:
            b0 = hb + A(s * 0.05, hh * 0.45, hl * 0.06); b1 = b0 + A(s * 0.17, 0.42, -0.16); b2 = b1 + A(s * 0.04, 0.2, 0.02)
            add('head', 'bone', 0.008, cone(b0, b1, 0.019, 0.011)); add('head', 'bone', 0.006, cone(b1, b2, 0.011, 0.006))
            for tt, d in ((0.12, A(s * 0.02, 0.05, 0.13)), (0.3, A(s * 0.03, 0.06, 0.12)), (0.62, A(s * 0.06, 0.1, 0.08)), (1.0, A(-s * 0.06, 0.12, 0.06)), (1.0, A(s * 0.08, 0.12, -0.02))):
                bm = b0 + (b1 - b0) * tt
                add('head', 'bone', 0.005, cone(bm, bm + d, 0.012, 0.006))
        if S.get('palmate'):   # a bull wapiti's rack, oversized: a long beam sweeping up and back, six tines a side
            b0 = hb + A(s * 0.07, hh * 0.45, hl * 0.04)
            path = [A(0, 0, 0), A(s * 0.1, 0.22, -0.06), A(s * 0.24, 0.52, -0.22), A(s * 0.33, 0.86, -0.4), A(s * 0.35, 1.16, -0.52), A(s * 0.29, 1.4, -0.56)]
            pts = [b0 + q for q in path]
            for i in range(5): add('head', 'bone', 0.012, cone(pts[i], pts[i + 1], 0.05 - i * 0.007, 0.043 - i * 0.007))
            for i, d in enumerate((A(s * 0.04, 0.06, 0.36), A(s * 0.03, 0.1, 0.32), A(s * 0.02, 0.16, 0.3), A(0, 0.3, 0.3), A(-s * 0.03, 0.24, 0.2))):
                a = pts[min(i, 4)] + (pts[min(i + 1, 5)] - pts[min(i, 4)]) * (0.15 if i == 0 else 0.5)
                add('head', 'bone', 0.008, cone(a, a + d, 0.028, 0.01))
            add('head', 'bone', 0.008, cone(pts[5], pts[5] + A(-s * 0.06, 0.16, -0.04), 0.024, 0.01))
    if S.get('jaw'):
        add('jaw', hz, 0.012, cone(hb + A(0, -hh * 0.3, hl * 0.18), tip + A(0, -hh * 0.18, -hl * 0.06), hh * 0.2, hh * 0.13))
        for s in (1, -1): add('jaw', 'bone', 0.003, cone(tip + A(s * hh * 0.1, -hh * 0.02, -hl * 0.06), tip + A(s * hh * 0.1, -hh * 0.14, -hl * 0.04), 0.007 * sz, 0.003))
    if S.get('beard'): add('head', 'dark', 0.008, cone(tip + A(0, -hh * 0.25, -hl * 0.18), tip + A(0, -hh * 0.75, -hl * 0.22), 0.022, 0.01))
    if S.get('comb'):
        add('head', 'comb', 0.006, ell(hb + A(0, hh * 0.55, hl * 0.3), (0.012, 0.035, 0.045)))
        add('head', 'beak', 0.004, cone(hb + A(0, 0, hl * 0.5), hb + A(0, -0.015, hl * 1.0), 0.018, 0.004))
        add('head', 'comb', 0.004, sph(hb + A(0, -hh * 0.35, hl * 0.55), 0.014))
    if kind == 'badger':  # the black stripes through the eyes are painted after meshing
        pass
    # ---------------- tail ----------------
    tb = bp['tail']; tl = S['tail']
    if S.get('mane') and tl > 0.3:
        for i in range(3):
            a0 = tb + A((i - 1) * 0.02, -0.03, -0.03); a1 = tb + A((i - 1) * 0.05, -tl * 0.95, -tl * 0.18 - 0.04 * i)
            add('tail', 'mane', 0.03, cone(a0, a1, 0.05, 0.022))
    elif S.get('cat'):
        pts = [tb + A(0, -0.02, -0.02), tb + A(0, -tl * 0.3, -tl * 0.25), tb + A(0, -tl * 0.6, -tl * 0.36), tb + A(0, -tl * 0.56, -tl * 0.56)]
        for i in range(3): add('tail', 'main', 0.025, cone(pts[i], pts[i + 1], 0.046 - i * 0.005, 0.04 - i * 0.005))
        add('tail', 'dark', 0.01, sph(pts[3], 0.03))
    elif S.get('bushy') or kind == 'wolf':
        add('tail', 'main', 0.03, ell(tb + A(0, -tl * 0.4, -tl * 0.35), (tl * 0.16, tl * 0.5, tl * 0.16), (0.75, 0, 0)))
        add('tail', 'light' if S.get('bushy') else 'dark', 0.015, sph(tb + A(0, -tl * 0.78, -tl * 0.62), tl * 0.11))
    elif tl > 0.3:
        add('tail', 'main', 0.03, cone(tb + A(0, 0, -0.02), tb + A(0, -tl * 0.85, -tl * 0.3), 0.045, 0.03))
        add('tail', 'dark', 0.02, ell(tb + A(0, -tl * 0.92, -tl * 0.33), (0.045, 0.09, 0.045)))
    elif kind == 'chicken':
        for s in (1, -1): add('tail', 'main', 0.02, ell(tb + A(s * 0.02, 0.07, -0.03), (0.02, 0.085, 0.06), (0.55, s * 0.25, 0)))
        add('tail', 'dark', 0.015, ell(tb + A(0, 0.09, -0.05), (0.015, 0.08, 0.05), (0.75, 0, 0)))
    elif kind == 'boar':
        add('tail', 'main', 0.01, cone(tb + A(0, 0, -0.01), tb + A(0, -tl * 0.9, -0.05), 0.016, 0.01))
        add('tail', 'mane', 0.006, ell(tb + A(0, -tl * 1.0, -0.055), (0.016, 0.035, 0.016)))
    elif kind == 'pig':
        add('tail', 'main', 0.01, cone(tb + A(0, 0, -0.01), tb + A(0.02, 0.03, -0.06), 0.012, 0.008))
    else:
        add('tail', 'light' if kind in ('deer', 'rabbit', 'goat') else 'main', 0.02, ell(tb + A(0, -tl * 0.2, -tl * 0.3), (tl * 0.35, tl * 0.55, tl * 0.3), (0.5, 0, 0)))
    # ---------------- legs ----------------
    for n in ('lf', 'rf', 'lb', 'rb'):
        if S.get('legs2') and n in ('lf', 'rf'): continue
        p = bp[n]; k = bp[n + '2']; back = n[1] == 'b'; x = p[0]
        if kind == 'chicken':
            add(n, 'main', 0.02, ell(p + A(0, 0.01, 0), (t * 1.4, 0.05, t * 1.6)))
            add(n + '2', 'beak', 0.006, cone(k, A(x, 0.02, p[2] + 0.01), t * 0.36, t * 0.3))
            add(n, 'beak', 0.006, cone(p + A(0, -0.03, 0), k, t * 0.4, t * 0.36))
            for a in (-0.5, 0, 0.5): add(n + '2', 'beak', 0.004, cone(A(x, 0.01, p[2]), A(x + math.sin(a) * 0.05, 0.008, p[2] + math.cos(a) * 0.05), 0.007, 0.004))
            continue
        lt = 1.3 if kind == 'bear' else 1.0
        lz = 'dark' if (S.get('socks') or kind == 'badger' or S.get('darkHead')) else 'main'
        upz = 'dark' if kind == 'badger' else 'main'
        foot = A(x, 0.07 if not S.get('paws') else 0.06, k[2] + (0.02 if back else 0.0))
        if back:
            add(n, upz, 0.08 * sz, ell(p * A(0.85, 1, 1) + A(0, bh * 0.08, -0.02), (min(t * 1.0, bw * 0.17), min(L * 0.3, bh * 0.32), min(t * 1.6, bl * 0.14))))         # haunch / thigh
            add(n, upz, 0.02, cone(p + A(0, -L * 0.1, 0), k, t * 0.72 * lt, t * 0.5 * lt))
        else:
            add(n, upz, 0.07 * sz, ell(p + A(0, bh * 0.1, 0.02), (min(t * 0.9, bw * 0.18), bh * 0.36, min(t * 1.3, bl * 0.12)), (0.15, 0, 0)))   # shoulder blade
            add(n, upz, 0.02, cone(p + A(0, -L * 0.05, 0.01), k, t * 0.68 * lt, t * 0.48 * lt))
        add(n + '2', lz, 0.015, sph(k, t * 0.5 * lt))                                                        # knee / hock
        add(n + '2', lz, 0.015, cone(k, foot, t * 0.42 * lt, t * 0.34 * lt))                                       # cannon
        if S.get('paws'):
            pw = t * (0.6 if kind == 'bear' else 0.55)
            add(n + '2', lz, 0.025, ell(A(x, 0.045 if kind == 'bear' else 0.035, foot[2] + pw * 0.4), (pw, 0.05 if kind == 'bear' else 0.036, pw * 1.3)))
            if kind == 'bear':
                for s in (-1, 0, 1): add(n + '2', 'bone', 0.003, cone(A(x + s * pw * 0.45, 0.03, foot[2] + pw * 1.5), A(x + s * pw * 0.5, 0.008, foot[2] + pw * 1.85), 0.009, 0.003))
        elif S.get('hop'):
            add(n + '2', lz, 0.01, ell(A(x, 0.022, foot[2] + (0.04 if back else 0.015)), (t * 0.42, 0.022, t * (1.25 if back else 0.7))))
        else:
            hz2 = 'hoof'
            add(n + '2', lz, 0.012, sph(A(x, 0.085, foot[2] + 0.005), t * 0.4))                           # fetlock
            add(n + '2', hz2, 0.008, cone(A(x, 0.075, foot[2] + 0.004), A(x, t * 0.36, foot[2] + t * 0.22), t * 0.33, t * 0.36))
    return P


def post_zones(kind, S, V, zone, dom, bp):
    """markings that follow the surface rather than a part"""
    zi = {z: i for i, z in enumerate(ZONES)}
    x, y, z = V[:, 0], V[:, 1], V[:, 2]
    if S.get('spots'):
        n = np.sin(x * 9 + 1) * np.sin(y * 7 + z * 5) + np.sin(z * 11 - x * 3) * 0.6 + 0.4 * np.sin(x * 23 + y * 19)
        zone[(zone == zi['main']) & (n > 0.45) & (dom != QB.index('head'))] = zi['spot']
    if kind == 'badger':
        hb = bp['head']; on = (dom == QB.index('head')) | (dom == QB.index('jaw'))
        band = (np.abs(np.abs(x) - 0.052) < 0.02) & (z > hb[2] - 0.06) & (y > hb[1] - 0.06)
        zone[on & band & (zone != zi['eye'])] = zi['dark']
    if S.get('saddle'):
        n = np.sin(x * 31 + z * 7) * 0.02 + np.sin(z * 23) * 0.015
        zone[(zone == zi['main']) & (y > S['h'] + S['body'][1] * 0.12 + n) & (z < S['body'][2] * 0.3) & (z > -S['body'][2] * 0.45) & (dom == QB.index('body'))] = zi['dark']
    if kind == 'fox':
        on = (dom == QB.index('head')) & (y < bp['head'][1] - S['head'][1] * 0.12) & (z > bp['head'][2])
        zone[on & (zone == zi['main'])] = zi['light']
    if kind == 'deer' or kind == 'elk':
        legs = np.isin(dom, [QB.index(b) for b in ('lf2', 'rf2', 'lb2', 'rb2')])
        zone[legs & (zone == zi['main'])] = zi['dark'] if kind == 'elk' else zone[legs & (zone == zi['main'])]
    return zone


def build_quad(name, kind, doe=False):
    S = SPEC[kind]; bp = bone_pos(S); P = quad_prims(kind, S, bp, doe)
    def sdf(Q):
        d = np.full(len(Q), 1e3, np.float32)
        for bone, zone, k, fn in P: d = C.smin(d, fn(Q).astype(np.float32), k)
        return d
    bw, bh, bl = S['body']; hb = bp['head']; hl = S['head'][2]
    zmin = -bl / 2 - S['tail'] * 1.0 - 0.15; zmax = max(bl / 2, hb[2] + hl * 1.1) + 0.12
    ymax = max(S['h'] + bh, hb[1] + S['head'][1] + (1.65 if S.get('palmate') else 0.68 if S.get('antlers') else 0.25)) + 0.05
    xmax = bw / 2 + 0.2 + (0.45 if S.get('palmate') else 0.3 if S.get('antlers') or S.get('horns') else 0)
    step = max(0.0024, max(bl, S['h']) / 270)
    v, f = band_mesh(sdf, (-xmax, -0.03, zmin), (xmax, ymax, zmax), step)
    big = S.get('demi')
    ob = to_blender(name, v, f); decimate(ob, 40000); decimate(ob, 5200 if big else 2900 if bl > 0.7 else 1800)   # two passes: one symmetric pass stalls on big meshes
    V, F = mesh_arrays(ob)
    bones = sorted(set(b for b, _, _, _ in P))
    ds = np.stack([fn(V) for _, _, _, fn in P], 1)
    zone = np.array([ZONES.index(P[i][1]) for i in ds.argmin(1)], np.uint8)
    D = np.stack([ds[:, [i for i, p in enumerate(P) if p[0] == b]].min(1) for b in bones], 1); dmin = D.min(1, keepdims=True)
    W = np.exp(-np.maximum(D - dmin, 0) / (0.022 * max(0.5, min(1.6, S['h'] + 0.35))))
    idx = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, idx, 1); w[w < 0.03] = 0; w /= w.sum(1, keepdims=True)
    si = np.array([[QB.index(bones[j]) for j in row] for row in idx], np.uint8)
    zone = post_zones(kind, S, V, zone, si[:, 0], bp)
    N = vertex_normals(V, F)
    ao = vertex_ao(V, F, N, rays=24, dist=0.2 * max(0.4, S['h'] + 0.3))
    log(name, len(V), 'verts', len(F), 'tris')
    return dict(pos=V, index=F, zone=zone, ao=ao, si=si, sw=np.round(w * 255).astype(np.uint8), bones=QB, parent=QPAR, bp={k: [float(c) for c in v] for k, v in bp.items()})


# ======================= birds =======================
BIRDS = {
    # length scale s: crow ~0.47 m long, raven ~0.62, mallard ~0.55, barn owl ~0.35 (big head, short tail), bat ~0.4 m span
    'crow': dict(s=1.0, body=(0.055, 0.055, 0.12), head=0.042, beak=0.055, wing=(0.46, 0.085), tail=(0.1, 0.06), legs=True),
    'raven': dict(s=1.3, body=(0.055, 0.056, 0.125), head=0.043, beak=0.07, wing=(0.5, 0.09), tail=(0.12, 0.07), legs=True, wedge=True),
    'duck': dict(s=1.0, body=(0.075, 0.065, 0.15), head=0.04, beak=0.05, wing=(0.4, 0.08), tail=(0.05, 0.05), duck=True),
    'owl': dict(s=1.0, body=(0.08, 0.1, 0.085), head=0.065, beak=0.018, wing=(0.46, 0.12), tail=(0.06, 0.06), owl=True, legs=True),
    'bat': dict(s=1.0, body=(0.03, 0.03, 0.055), head=0.024, beak=0.0, wing=(0.22, 0.12), tail=(0.0, 0.0), bat=True),
}


def bird_prims(name, B):
    bx, by, bz = B['body']; hr = B['head']; P = []
    add = lambda bone, zone, k, fn: P.append((bone, zone, k, fn))
    c = A(0, 0.1, 0)
    add('body', 'main', 0, ell(c, (bx, by, bz)))
    if B.get('duck'):
        add('body', 'light', 0.02, ell(c + A(0, -0.015, 0.06), (bx * 0.92, by * 0.85, bz * 0.5)))   # breast
    if B.get('owl'): add('body', 'light', 0.02, ell(c + A(0, -0.01, 0.03), (bx * 0.85, by * 0.85, bz * 0.7)))
    hc = c + A(0, by * 0.85 + hr * (0.3 if B.get('owl') else 0.5), bz * (0.45 if B.get('owl') else 0.95))
    add('head', 'mane' if B.get('duck') else 'main', 0.02, sph(hc, hr))
    if B.get('duck'): add('body', 'bone', 0.006, cone(hc + A(0, -hr * 0.9, -hr * 0.2), c + A(0, by * 0.6, bz * 0.7), hr * 0.62, hr * 0.7))  # white collar zone on neck
    if B.get('owl'):
        add('head', 'light', 0.006, ell(hc + A(0, -hr * 0.05, hr * 0.62), (hr * 0.9, hr * 0.95, hr * 0.32)))   # facial disc
        for s in (1, -1): add('head', 'eye', 0.003, sph(hc + A(s * hr * 0.35, hr * 0.05, hr * 0.82), hr * 0.13))
        add('head', 'beak', 0.003, cone(hc + A(0, -hr * 0.05, hr * 0.88), hc + A(0, -hr * 0.35, hr * 0.98), hr * 0.08, 0.002))
    elif B.get('bat'):
        for s in (1, -1): add('head', 'main', 0.004, ell(hc + A(s * hr * 0.5, hr * 0.9, -hr * 0.1), (hr * 0.25, hr * 0.7, hr * 0.12)))
        add('head', 'main', 0.006, cone(hc, hc + A(0, -hr * 0.2, hr * 1.2), hr * 0.6, hr * 0.3))
        for s in (1, -1): add('head', 'eye', 0.002, sph(hc + A(s * hr * 0.4, hr * 0.15, hr * 0.7), hr * 0.12))
    else:
        bl = B['beak']; add('head', 'beak' if B.get('duck') else 'dark', 0.004, cone(hc + A(0, -hr * 0.1, hr * 0.6), hc + A(0, -hr * (0.35 if B.get('duck') else 0.25), hr * 0.6 + bl), hr * (0.42 if B.get('duck') else 0.32), 0.004 if not B.get('duck') else 0.012))
        for s in (1, -1): add('head', 'eye', 0.002, sph(hc + A(s * hr * 0.6, hr * 0.15, hr * 0.5), hr * 0.13))
    # wings spread in the rest pose (folding is a bone rotation)
    span, chord = B['wing']
    for s, w1, w2 in ((1, 'wl', 'wl2'), (-1, 'wr', 'wr2')):
        root = c + A(s * bx * 0.6, by * 0.35, bz * 0.25)
        mid = root + A(s * span * 0.45, 0.01, -chord * 0.1)
        tip = mid + A(s * span * 0.55, 0.0, -chord * 0.45)
        th = 0.008 if not B.get('bat') else 0.004
        wz = 'main' if not B.get('duck') else 'main'
        add(w1, wz, 0.012, lambda Q, a=root, b=mid: np.maximum(C.sd_round_cone(Q, a + A(0, 0, -chord * 0.4), b + A(0, 0, -chord * 0.4), chord * 0.55, chord * 0.5) , np.abs(Q[:, 1] - (a[1] + b[1]) / 2) - th))
        if B.get('bat'):
            add(w2, 'mane', 0.01, lambda Q, a=mid, b=tip: np.maximum(C.sd_round_cone(Q, a + A(0, 0, -chord * 0.35), b + A(0, 0, -chord * 0.1), chord * 0.6, chord * 0.15), np.abs(Q[:, 1] - a[1]) - th))
        else:
            add(w2, 'dark' if B.get('owl') else 'main', 0.01, lambda Q, a=mid, b=tip: np.maximum(C.sd_round_cone(Q, a + A(0, 0, -chord * 0.4), b, chord * 0.5, chord * 0.12), np.abs(Q[:, 1] - a[1]) - th * 0.8))
    tl, tw = B['tail']
    if tl > 0:
        tb = c + A(0, by * 0.1, -bz * 0.9)
        add('tail', 'main', 0.01, lambda Q, tb=tb: np.maximum(C.sd_ellipsoid(Q, tb + A(0, 0, -tl * 0.6), (tw, 0.02, tl)), np.abs(Q[:, 1] - tb[1]) - 0.007))
    if B.get('legs'):
        for s in (1, -1): add('body', 'dark' if not B.get('owl') else 'light', 0.004, cone(c + A(s * bx * 0.35, -by * 0.6, 0.0), A(s * bx * 0.35, 0.005, 0.01), 0.008, 0.005))
    if B.get('duck'):
        for s in (1, -1): add('body', 'beak', 0.004, ell(A(s * bx * 0.4, 0.01, -0.01), (0.022, 0.005, 0.03)))
    bp = dict(root=A(0, 0, 0), body=c, head=hc + A(0, -hr * 0.6, -hr * 0.4), wl=c + A(bx * 0.6, by * 0.35, bz * 0.25), wr=c + A(-bx * 0.6, by * 0.35, bz * 0.25), tail=c + A(0, by * 0.1, -bz * 0.85))
    bp['wl2'] = bp['wl'] + A(span * 0.45, 0.01, -chord * 0.1); bp['wr2'] = bp['wr'] + A(-span * 0.45, 0.01, -chord * 0.1)
    return P, bp


def build_bird(name):
    B = BIRDS[name]; P, bp = bird_prims(name, B)
    def sdf(Q):
        d = np.full(len(Q), 1e3, np.float32)
        for bone, zone, k, fn in P: d = C.smin(d, fn(Q).astype(np.float32), k)
        return d
    span = B['wing'][0]; xmax = B['body'][0] * 0.6 + span + 0.05
    v, f = band_mesh(sdf, (-xmax, -0.01, -0.35), (xmax, 0.32, 0.3), 0.003)
    ob = to_blender('bird_' + name, v, f); decimate(ob, 20000); decimate(ob, 700)
    V, F = mesh_arrays(ob)
    bones = sorted(set(b for b, _, _, _ in P))
    ds = np.stack([fn(V) for _, _, _, fn in P], 1)
    zone = np.array([ZONES.index(P[i][1]) for i in ds.argmin(1)], np.uint8)
    D = np.stack([ds[:, [i for i, p in enumerate(P) if p[0] == b]].min(1) for b in bones], 1); dmin = D.min(1, keepdims=True)
    W = np.exp(-np.maximum(D - dmin, 0) / 0.01)
    idx = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, idx, 1); w[w < 0.03] = 0; w /= w.sum(1, keepdims=True)
    si = np.array([[BB.index(bones[j]) for j in row] for row in idx], np.uint8)
    s = B['s']; V = V * s
    log('bird', name, len(V), 'verts', len(F), 'tris')
    return dict(pos=V, index=F, zone=zone, ao=np.full(len(V), 0.95, np.float32), si=si, sw=np.round(w * 255).astype(np.uint8), bones=BB, parent=BPAR, bp={k: [float(c) * s for c in v] for k, v in bp.items()})


if __name__ == '__main__':
    bpy.ops.wm.read_factory_settings(use_empty=True)
    only = sys.argv[1].split(',') if len(sys.argv) > 1 else None
    prev = {}
    if only and os.path.exists(OUT + 'animals.json'):   # keep the meshes we are not rebuilding
        j = json.load(open(OUT + 'animals.json')); bin_ = open(OUT + 'animals.bin', 'rb').read()
        for k, e in j['meshes'].items():
            m = {f: np.frombuffer(bin_, dtype=e[f][2], count=e[f][1], offset=e[f][0]) for f in e if isinstance(e[f], list) and len(e[f]) == 3 and isinstance(e[f][2], str)}
            m.update({f: e[f] for f in ('count', 'bones', 'parent', 'bp') if f in e}); prev[k] = m
    jobs = [(k, k, False) for k in SPEC] + [('deer_doe', 'deer', True)] + [('bird_' + b, None, b) for b in BIRDS]
    meshes = {}
    for name, kind, extra in jobs:
        if only and name not in only:
            if name in prev: meshes[name] = prev[name]
            continue
        meshes[name] = build_bird(extra) if kind is None else build_quad(name, kind, extra)
    blob = bytearray(); toc = {}
    def put(arr, dt):
        global blob
        a = np.ascontiguousarray(arr, dtype=dt).ravel(); off = len(blob); blob += a.tobytes()
        while len(blob) % 4: blob += b'\0'
        return [off, a.size, np.dtype(dt).name]
    for name, m in meshes.items():
        pos = np.asarray(m['pos'], np.float32).reshape(-1)
        e = {'count': len(pos) // 3, 'pos': put(pos, np.float32), 'index': put(np.asarray(m['index']).reshape(-1), np.uint16), 'zone': put(m['zone'], np.uint8),
             'ao': put(np.clip(np.asarray(m['ao'], np.float32) * (255 if np.asarray(m['ao']).dtype != np.uint8 else 1), 0, 255), np.uint8), 'si': put(m['si'], np.uint8), 'sw': put(m['sw'], np.uint8),
             'bones': m.get('bones'), 'parent': m.get('parent'), 'bp': m.get('bp')}
        toc[name] = e
    # write under temporary names, check they read back, then swap both in
    open(OUT + 'animals.bin.tmp', 'wb').write(bytes(blob)); json.dump({'meshes': toc, 'zones': ZONES}, open(OUT + 'animals.json.tmp', 'w'))
    jj = json.load(open(OUT + 'animals.json.tmp')); bb = open(OUT + 'animals.bin.tmp', 'rb').read()
    for k, e in jj['meshes'].items():
        for f in ('pos', 'index', 'zone', 'ao', 'si', 'sw'):
            o, c, dt = e[f]; assert dt in ('float32', 'uint8', 'uint16') and o + c * np.dtype(dt).itemsize <= len(bb), (k, f)
        assert e['bones'] and e['bp'] and e['parent'], k
        assert np.frombuffer(bb, np.uint16, e['index'][1], e['index'][0]).max() < e['count'], k
    os.replace(OUT + 'animals.bin.tmp', OUT + 'animals.bin'); os.replace(OUT + 'animals.json.tmp', OUT + 'animals.json')
    log('wrote', len(blob), 'bytes,', len(toc), 'meshes')
