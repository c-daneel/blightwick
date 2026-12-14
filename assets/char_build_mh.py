import json
"""Blightwick characters on the MakeHuman (CC0) body: run after mh/mh_build.py.
Reuses char_build's charts, AO, painting raster, hair/beard/hat builders and the export format; replaces the
blob-sculpted body with the fitted MakeHuman mesh and paints the face on its real features.
"""
import sys, os
import numpy as np
from scipy.spatial import cKDTree
sys.path.insert(0, os.path.dirname(__file__))
import char_build as CB
import charsdf as C
from char_build import (log, chart_split, vertex_normals, vertex_ao, raster, paint_part, fill_cloth, dilate, save_atomic, small_mesh, top4,
                        REG, TS, OUT, CACHE, BONES, BI, CHART_OF, hnoise, paint_body as paint_body_old)
import bpy

# the new head sits a little forward of the old sculpt; hair, beards and hats are shaped in the old frame against the
# new head moved back by DELTA, then moved forward by DELTA
DELTA = np.array([0, -0.003, 0.028], np.float32)
EYE = np.array([0.0292, 1.7525, 0.1064], np.float32); EYE_R = 0.0159
MOUTH_Y = 1.6775


def head_field(V, F, Wh):
    """signed distance to the new head (and neck), from dense surface samples"""
    sel = [t for t in F if Wh[t].mean() > 0.3 or V[t, 1].mean() > 1.56]
    T = V[np.array(sel)]; n = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]); n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12
    k = 7; S = []; N = []
    for i in range(k + 1):
        for j in range(k + 1 - i):
            a, b = i / k, j / k; c = 1 - a - b
            S.append(T[:, 0] * c + T[:, 1] * a + T[:, 2] * b); N.append(n)
    S = np.concatenate(S); N = np.concatenate(N)
    tree = cKDTree(S)
    log('head field samples', len(S))
    def fn(P):
        Q = (P + DELTA).astype(np.float32)
        d, i = tree.query(Q, workers=-1)
        sg = np.sign(np.einsum('ij,ij->i', Q - S[i], N[i])); sg[sg == 0] = 1
        return (d * sg).astype(np.float32)
    return fn


def paint_body(P, Nn, chart, U):
    if chart == 'inner':
        n = len(P); return np.full(n, 0.1, np.float32), np.full(n, REG['skin'], np.int32), np.full(n, 0.05, np.float32)   # shadowed insides
    is_eye = chart == 'eyes'
    if is_eye: chart = 'head'
    if chart != 'head': return paint_body_old(P, Nn, chart, U)
    n = len(P); x, y, z = P[:, 0], P[:, 1], P[:, 2]; ax = np.abs(x)
    R = 0.5 + 0.02 * hnoise(P, 200); G = np.full(n, REG['skin'], np.int32); B = np.full(n, 0.18, np.float32)
    front = z > 0.06
    # eyes: the eyeball itself (white, iris, pupil); a dark lash line where the lids meet it
    c = np.stack([np.sign(x) * EYE[0], np.full(n, EYE[1]), np.full(n, EYE[2])], 1)
    dv = P - c; r = np.linalg.norm(dv, axis=1); dn = dv / np.maximum(r, 1e-9)[:, None]
    ball = front & (r < EYE_R + 0.002) & is_eye     # the eyeballs have their own chart
    G[ball] = REG['eyewhite']; B[ball] = 0.55
    R[ball] = 0.41 - 0.12 * np.clip((dn[ball, 1] - 0.05) / 0.35, 0, 1) - 0.06 * np.clip((np.abs(dn[ball, 0]) - 0.35) / 0.4, 0, 1)   # lid shadow, corners
    # iris and pupil as clean discs in the eye chart's front projection (the eyeballs are only a few facets)
    ir = np.hypot(np.abs(x) - EYE[0], y - (EYE[1] - 0.0008))
    iris = ball & (ir < 0.0062)
    G[iris] = REG['iris']; R[iris] = 0.33 + ir[iris] * 22
    R[iris & (ir > 0.0053)] = 0.22                                                                                               # limbal ring
    R[ball & (ir < 0.0026)] = 0.07
    R[ball & (np.hypot(np.abs(x) - EYE[0] + 0.0018, y - EYE[1] - 0.0016) < 0.0011)] = 0.8                                       # catch-light
    sk = front & ~ball
    R[sk] -= 0.07 * np.exp(-((r[sk] - EYE_R) / 0.007) ** 2) * (0.6 + 0.4 * (y[sk] > EYE[1]))                                  # soft shadow round the eye
    # brows: an arch over each eye, thicker at the inner end
    bx = (ax - (EYE[0] + 0.004)) / 0.024
    by = (y - (EYE[1] + 0.0205) + 0.005 * bx ** 2) / (0.0042 * (1.2 - 0.45 * np.clip(bx, -1, 1)))
    bro = front & (bx ** 2 + by ** 2 < 1)
    G[bro] = REG['brow']; R[bro] = 0.5 - 0.06 * (1 - np.clip(bx[bro] ** 2 + by[bro] ** 2, 0, 1))
    # lips and the line between them
    lp = front & (z > 0.121 - 6.0 * x * x) & (((x / 0.0255) ** 2 + ((y - MOUTH_Y - 0.0005) / 0.0155) ** 2) < 1)
    B[lp] = 0.3; R[lp] -= 0.035                   # lips: just a touch darker and glossier than the skin
    # nostrils, under the tip
    nos = front & (z > 0.125) & ((((ax - 0.0085) / 0.0042) ** 2 + ((y - 1.7) / 0.0028) ** 2) < 1) & (Nn[:, 1] < 0.2)
    R[nos] = 0.2
    # beard shadow on the jaw and upper lip (only tinted on men)
    jaw = (y < 1.708 - 0.03 * np.clip(ax / 0.065, 0, 1)) & (y > 1.585) & (z > 0.0) & (G == REG['skin'])
    stache = (y > MOUTH_Y + 0.008) & (y < 1.699) & (ax < 0.03) & (z > 0.11) & (G == REG['skin'])
    G[jaw | stache] = REG['stubble']
    G[y < 1.585] = REG['skin']
    return R, G, B


def age_marks(P, R, chart):
    x, y, z = P[:, 0], P[:, 1], P[:, 2]; ax = np.abs(x)
    if chart == 'head':
        front = z > 0.06
        yy = y - 1.79 + 0.9 * x * x
        fl = front & (yy > 0) & (yy < 0.03) & (ax < 0.058) & (np.abs(((yy / 0.0072) % 1.0) - 0.5) < 0.13)
        R[fl] -= 0.09
        ang = np.arctan2(y - EYE[1], ax - 0.045)
        cf = front & (ax > 0.045) & (ax < 0.064) & (np.abs(y - EYE[1]) < 0.012) & (np.abs(((ang / 0.28) % 1.0) - 0.5) < 0.12)
        R[cf] -= 0.08
        bag = front & (np.abs(((ax - EYE[0]) / 0.015) ** 2 + ((y - (EYE[1] - 0.0135)) / 0.0055) ** 2 - 1) < 0.35)
        R[bag] -= 0.07
        t = np.clip((1.703 - y) / 0.04, 0, 1); fx = 0.017 + t * 0.012
        nl = front & (y < 1.705) & (y > 1.664) & (np.abs(ax - fx) < 0.0018)
        R[nl] -= 0.12
        nk = (y < 1.64) & (y > 1.57) & (z > 0.0) & (np.abs(((y / 0.011) % 1.0) - 0.5) < 0.1)
        R[nk] -= 0.06
        R -= 0.03
    elif chart in ('armL', 'armR'):
        hand = y < 0.985
        sp = (np.sin(x * 900 + 1) * np.sin(y * 800 + 2) * np.sin(z * 950)) > 0.82
        R[hand & sp] -= 0.1
        R[hand & (np.abs(((y / 0.006) % 1.0) - 0.5) < 0.08) & (y < 0.9)] -= 0.04
    return R


PARTS = CACHE + 'mh_parts.npz'
_parts = dict(np.load(PARTS)) if os.path.exists(PARTS) else {}
def taubin_mesh(V, F, iters=6, lam=0.5, mu=-0.53):
    nb = [set() for _ in range(len(V))]
    for a_, b_, c_ in F: nb[a_] |= {b_, c_}; nb[b_] |= {a_, c_}; nb[c_] |= {a_, b_}
    nb = [np.array(sorted(x)) for x in nb]; V = V.copy()
    for _ in range(iters):
        for k in (lam, mu): V = V + k * (np.array([V[n].mean(0) if len(n) else V[i] for i, n in enumerate(nb)]) - V)
    return V.astype(np.float32)
def cached_small(key, sdf, lo, hi, step, tris, name):
    key = key + '_v2'
    if key + '_v' in _parts: return _parts[key + '_v'], _parts[key + '_f']
    V, F = small_mesh(sdf, lo, hi, step, int(tris * 1.8), name); V = taubin_mesh(V, F)
    _parts[key + '_v'] = V; _parts[key + '_f'] = F; np.savez(PARTS, **_parts); return V, F


CB.RECT['beard'] = (0.5, 0.0, 0.25, 0.125); CB.RECT['eyes'] = (0.5, 0.125, 0.125, 0.125); CB.RECT['inner'] = (0.625, 0.125, 0.125, 0.125)   # clear of the cloth swatches
_cyl = CB.cyl_uv
def cyl_uv(P, chart):
    if chart == 'eyes': return np.clip((P[:, 0] + 0.055) / 0.11, 0, 1), np.clip((P[:, 1] - 1.725) / 0.055, 0, 1)
    if chart == 'inner': return np.clip((P[:, 0] + 0.05) / 0.1, 0, 1), np.clip((P[:, 1] - 1.64) / 0.09, 0, 1)
    return _cyl(P, chart)
CB.cyl_uv = cyl_uv


def smooth_normals(V, F, iters=2):
    N = vertex_normals(V, F)
    nb = [set() for _ in range(len(V))]
    for a_, b_, c_ in F: nb[a_] |= {b_, c_}; nb[b_] |= {a_, c_}; nb[c_] |= {a_, b_}
    nb = [np.array(sorted(x)) for x in nb]
    for _ in range(iters):
        N = np.array([N[i] * 0.5 + N[n].mean(0) * 0.5 for i, n in enumerate(nb)])
        N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-9
    return N.astype(np.float32)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    z = np.load(CACHE + 'body_mh.npz')
    V0, F, W = z['V0'], z['F'], z['W']
    deltas = {'f': z['Vf'] - V0, 'slim': z['Vslim'] - V0, 'stout': z['Vstout'] - V0, 'old': z['Vold'] - V0}
    log('max deltas', {k: float(np.abs(d).max()) for k, d in deltas.items()})
    dom = np.array([CHART_OF[BONES[i]] for i in W.argmax(1)])
    eye = z['eye']; tri_ch = []
    Tn = np.cross(V0[F[:, 1]] - V0[F[:, 0]], V0[F[:, 2]] - V0[F[:, 0]]); Tn /= np.linalg.norm(Tn, axis=1, keepdims=True) + 1e-12
    for t, tri in enumerate(F):
        c = list(dom[tri]); ch = max(set(c), key=c.count)
        cen = V0[tri].mean(0)
        if eye[tri].any(): ch = 'eyes'
        elif ch == 'head' and abs(cen[0]) < 0.036 and 1.665 < cen[1] < 1.715 and 0.08 < cen[2] < 0.124 and Tn[t, 2] < -0.05: ch = 'inner'   # mouth and nostril insides
        tri_ch.append(ch)
    src, UV, F2 = chart_split(V0, F, tri_ch)
    log('body', len(V0), '->', len(src), 'verts after uv split', len(F2), 'tris')
    N0 = vertex_normals(V0, F)
    NS = {k: smooth_normals(V0 + d, F) for k, d in deltas.items()}; NB = smooth_normals(V0, F)
    AO = vertex_ao(V0, F, N0, rays=160)
    nbs = [set() for _ in range(len(V0))]
    for a_, b_, c_ in F: nbs[a_] |= {b_, c_}; nbs[b_] |= {a_, c_}; nbs[c_] |= {a_, b_}
    nbs = [np.array(sorted(x)) for x in nbs]
    for _ in range(3): AO = np.array([AO[i] * 0.4 + AO[n].mean() * 0.6 for i, n in enumerate(nbs)], np.float32)
    AO[z['eye']] = np.minimum(AO[z['eye']], 0.8)
    idx, wt, _ = top4(W)
    meshes = {'body': dict(src=src, pos=V0[src], dF=deltas['f'][src], dSlim=deltas['slim'][src], dStout=deltas['stout'][src], dOld=deltas['old'][src],
                           uv=UV, ao=AO[src], si=idx[src], sw=wt[src], index=F2,
                           nrm=NB[src], nF=(NS['f'] - NB)[src], nSlim=(NS['slim'] - NB)[src], nStout=(NS['stout'] - NB)[src], nOld=(NS['old'] - NB)[src])}
    tex = np.zeros((TS, TS, 4), np.uint8); texOld = np.zeros((TS, TS, 4), np.uint8)
    P2 = UV[F2]; P3 = V0[src][F2]; N3 = N0[src][F2]
    for ch in ('head', 'eyes', 'inner', 'torso', 'armL', 'armR', 'legL', 'legR'):
        sel = [t for t in range(len(F2)) if tri_ch[t] == ch]
        raster(tex, P2[sel], P3[sel], N3[sel], lambda p, n, u, ch=ch: paint_body(p, n, ch, u))
        def aged(p, n, u, ch=ch):
            R, G, B = paint_body(p, n, ch, u); skin = (G == REG['skin']) | (G == REG['stubble']) | (G == REG['lips'])
            R2 = age_marks(p, R.copy(), ch); R = np.where(skin, R2, R); return R, G, B
        raster(texOld, P2[sel], P3[sel], N3[sel], aged)
    log('painted body')
    # hair, beards and hats against the new head
    C.head_sdf = head_field(V0, F, W[:, BI['head']])
    for style in ('short', 'crop', 'long', 'braid', 'bun', 'wild', 'tonsure', 'ponytail', 'bob', 'flowing', 'curly'):
        V, Fh = cached_small('hair_' + style, C.hair_sdf(style), (-0.15, 1.42, -0.2), (0.15, 1.93, 0.16), 0.003, 1100 if style in ('long', 'wild', 'braid', 'flowing', 'curly', 'bob', 'ponytail') else 800, 'hair_' + style)
        V = V + DELTA
        src_h, UVh, Fh2 = chart_split(V, Fh, ['hair'] * len(Fh)); Nh = vertex_normals(V, Fh)
        aoh = np.clip(0.55 + 0.45 * np.clip((V[:, 1] - 1.5) / 0.3, 0, 1), 0, 1)
        meshes['hair_' + style] = dict(src=src_h, pos=V[src_h], uv=UVh, ao=aoh[src_h], index=Fh2)
        raster(tex, UVh[Fh2], V[src_h][Fh2], Nh[src_h][Fh2], lambda p, n, u: paint_part(p, 'hair', u))
        log('hair', style, len(src_h), len(Fh2))
    for style in ('moustache', 'short', 'full', 'goatee', 'forked'):
        V, Fb = cached_small('beard_' + style, C.beard_sdf(style), (-0.1, 1.53, -0.05), (0.1, 1.75, 0.15), 0.002, 260 if style in ('moustache', 'goatee') else 600, 'beard_' + style)
        V = V + DELTA
        src_b, UVb, Fb2 = chart_split(V, Fb, ['beard'] * len(Fb)); Nb = vertex_normals(V, Fb)
        meshes['beard_' + style] = dict(src=src_b, pos=V[src_b], uv=UVb, ao=np.full(len(src_b), 0.9, np.float32), index=Fb2)
        raster(tex, UVb[Fb2], V[src_b][Fb2], Nb[src_b][Fb2], lambda p, n, u: paint_part(p, 'beard', u))
        log('beard', style, len(src_b), len(Fb2))
    for kind in ('coif', 'hood', 'cap', 'straw', 'beret', 'wimple'):
        lo, hi = ((-0.24, 1.48, -0.27), (0.24, 1.94, 0.24)) if kind == 'straw' else ((-0.17, 1.46, -0.27), (0.17, 1.94, 0.17))
        V, Fh = cached_small('hat_' + kind, C.hat_sdf(kind), lo, hi, 0.003, 1100 if kind in ('straw', 'wimple') else 900, 'hat_' + kind)
        V = V + DELTA
        Nh = vertex_normals(V, Fh)
        aoh = np.clip(0.6 + 0.4 * np.clip((V[:, 1] - 1.55) / 0.25, 0, 1), 0, 1)
        meshes['hat_' + kind] = dict(src=np.arange(len(V)), pos=V, uv=np.zeros((len(V), 2), np.float32), ao=aoh, index=Fh)
        log('hat', kind, len(V), len(Fh))
    fill_cloth(tex)
    tex = dilate(tex)
    import cv2
    save_atomic(OUT + 'body.png', img=cv2.cvtColor(tex, cv2.COLOR_RGBA2BGRA))
    sk = texOld[..., 3] > 0; old = tex.copy(); old[sk, 0] = texOld[sk, 0]
    save_atomic(OUT + 'body_old.png', img=cv2.cvtColor(dilate(old), cv2.COLOR_RGBA2BGRA))
    blob = bytearray(); toc = {}
    def put(arr, dt):
        nonlocal blob
        a = np.ascontiguousarray(arr, dtype=dt).ravel(); off = len(blob); blob += a.tobytes()
        while len(blob) % 4: blob += b'\0'
        return [off, a.size, np.dtype(dt).name]
    for name, m in meshes.items():
        e = {'count': len(m['pos'])}
        e['pos'] = put(m['pos'], np.float32); e['uv'] = put(m['uv'], np.float32); e['ao'] = put(np.clip(m['ao'] * 255, 0, 255), np.uint8)
        e['index'] = put(m['index'], np.uint16)
        for k in ('dF', 'dSlim', 'dStout', 'dOld', 'nrm', 'nF', 'nSlim', 'nStout', 'nOld'):
            if k in m: e[k] = put(m[k], np.float32)
        e['src'] = put(m['src'], np.uint16)
        if 'si' in m: e['si'] = put(m['si'], np.uint8); e['sw'] = put(np.round(m['sw'] * 255), np.uint8)
        toc[name] = e
    save_atomic(OUT + 'chars.bin', bytes(blob))
    JF = json.loads(str(z['JF'])) if 'JF' in z.files else None
    save_atomic(OUT + 'chars.json', js={'meshes': toc, 'regions': REG, 'tex': 'body.png', 'size': TS, 'jointsF': JF, 'credit': 'Body mesh and shapes: MakeHuman (makehumancommunity.org), CC0 1.0'})
    log('wrote', len(blob), 'bytes')


if __name__ == '__main__':
    main()
