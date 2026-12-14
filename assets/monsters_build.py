"""Blightwick monsters: spider (scaled for small and giant), tree-ent and dragon.
Each primitive of a sculpt owns a bone, a colour zone, a texture layer and a uv mapping; the mesh is
marching-cubed, decimated in Blender, skinned by soft nearest-bone distance and split where uv charts meet.
Output: blightwick/chars/monsters.json + monsters.bin"""
import sys, os, json, math
import numpy as np
sys.path.insert(0, os.path.dirname(__file__))
import charsdf as C
from char_build import to_blender, decimate, mesh_arrays, vertex_normals, vertex_ao, log
from skimage.measure import marching_cubes
import bpy

OUT = '/home/claude/blightwick/chars/'
A = lambda *v: np.array(v, np.float32)
LAYER = {'grass': 0, 'dirt': 1, 'stone': 3, 'timber': 5, 'planks': 6, 'bark': 9, 'hay': 10, 'rock': 11, 'white': 12, 'brick': 17, 'slate': 18, 'metal': 20, 'mossstone': 21, 'darkwood': 29, 'linen': 30, 'tiles': 8}


class Sculpt:
    def __init__(self):
        self.P = []; self.bones = []  # (name, parent, rest world pos)
    def bone(self, name, parent, pos): self.bones.append((name, parent, np.asarray(pos, np.float32)))
    def _add(self, op, fn, lo, hi, bone, zone, layer, k, uv):
        self.P.append(dict(op=op, fn=fn, lo=np.asarray(lo, np.float32), hi=np.asarray(hi, np.float32), bone=bone, zone=zone, layer=layer, k=k, uv=uv))
    # primitives: each with its own uv chart (axis, origin, repeat in metres)
    def cone(self, a, b, r1, r2, bone, zone, layer, k=0.0, rep=1.0, op='add'):
        a = np.asarray(a, np.float32); b = np.asarray(b, np.float32); r = max(r1, r2)
        self._add(op, lambda Q: C.sd_round_cone(Q, a, b, r1, r2), np.minimum(a, b) - r, np.maximum(a, b) + r, bone, zone, layer, k, ('axis', a, b, rep))
    def ell(self, c, rr, bone, zone, layer, k=0.0, rep=1.0, axis=(0, 0, 1), op='add'):
        c = np.asarray(c, np.float32); rr = np.asarray(rr, np.float32); ax = np.asarray(axis, np.float32)
        self._add(op, lambda Q: C.sd_ellipsoid(Q, c, rr), c - rr, c + rr, bone, zone, layer, k, ('axis', c - ax * rr.max(), c + ax * rr.max(), rep))
    def sph(self, c, r, bone, zone, layer, k=0.0, rep=1.0, op='add'):
        c = np.asarray(c, np.float32)
        self._add(op, lambda Q: C.sd_sphere(Q, c, r), c - r, c + r, bone, zone, layer, k, ('axis', c - A(0, r, 0), c + A(0, r, 0), rep))
    def box(self, c, half, rad, bone, zone, layer, k=0.0, rep=1.0, op='add'):
        c = np.asarray(c, np.float32); h = np.asarray(half, np.float32)
        self._add(op, lambda Q: C.sd_round_box(Q, c, h, rad), c - h, c + h, bone, zone, layer, k, ('axis', c - A(0, 0, h[2]), c + A(0, 0, h[2]), rep))

    def mesh(self, step, tris, name):
        lo = np.min([p['lo'] for p in self.P if p['op'] == 'add'], 0) - 0.05; hi = np.max([p['hi'] for p in self.P if p['op'] == 'add'], 0) + 0.05
        xs = np.arange(lo[0], hi[0] + step, step, dtype=np.float32); ys = np.arange(lo[1], hi[1] + step, step, dtype=np.float32); zs = np.arange(lo[2], hi[2] + step, step, dtype=np.float32)
        d = np.full((len(xs), len(ys), len(zs)), 1.0, np.float32)
        for p in self.P:
            pad = p['k'] * 2 + step * 3
            i0, i1 = [int(np.clip(np.searchsorted(xs, v), 0, len(xs))) for v in (p['lo'][0] - pad, p['hi'][0] + pad)]
            j0, j1 = [int(np.clip(np.searchsorted(ys, v), 0, len(ys))) for v in (p['lo'][1] - pad, p['hi'][1] + pad)]
            k0, k1 = [int(np.clip(np.searchsorted(zs, v), 0, len(zs))) for v in (p['lo'][2] - pad, p['hi'][2] + pad)]
            if i1 <= i0 or j1 <= j0 or k1 <= k0: continue
            X, Y, Z = np.meshgrid(xs[i0:i1], ys[j0:j1], zs[k0:k1], indexing='ij')
            Q = np.stack([X.ravel(), Y.ravel(), Z.ravel()], 1)
            v = p['fn'](Q).astype(np.float32).reshape(X.shape)
            sub = d[i0:i1, j0:j1, k0:k1]
            d[i0:i1, j0:j1, k0:k1] = C.smin(sub, v, p['k']) if p['op'] == 'add' else C.smax(sub, -v, p['k'])
        v, f, _, _ = marching_cubes(d, 0.0, spacing=(step, step, step))
        v = (v + lo).astype(np.float32)
        log(name, 'marching cubes', len(v), len(f))
        ob = to_blender(name, v, f.astype(np.int64)); decimate(ob, tris)
        return mesh_arrays(ob)

    def attrs(self, V, soft):
        """owner primitive, zone, layer and soft bone weights per vertex"""
        adds = [i for i, p in enumerate(self.P) if p['op'] == 'add']
        D = np.stack([self.P[i]['fn'](V) for i in adds], 1)
        owner = np.array(adds)[D.argmin(1)]
        bn = [b[0] for b in self.bones]
        Db = np.full((len(V), len(bn)), 1e3, np.float32)
        for j, i in enumerate(adds): b = bn.index(self.P[i]['bone']); Db[:, b] = np.minimum(Db[:, b], D[:, j])
        W = np.exp(-np.maximum(Db - Db.min(1, keepdims=True), 0) / soft)
        idx = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, idx, 1); w[w < 0.04] = 0; w /= w.sum(1, keepdims=True)
        return owner, idx.astype(np.uint8), np.round(w * 255).astype(np.uint8)


def chart_uv(p, Q):
    kind, a, b, rep = p['uv']
    ax = b - a; L = np.linalg.norm(ax) + 1e-9; u = ax / L
    ref = np.array([0, 1, 0], np.float32) if abs(u[1]) < 0.9 else np.array([1, 0, 0], np.float32)
    e1 = np.cross(u, ref); e1 /= np.linalg.norm(e1); e2 = np.cross(u, e1)
    d = Q - a; along = d @ u; rv = d - along[:, None] * u
    ang = np.arctan2(rv @ e2, rv @ e1); rad = np.maximum(np.linalg.norm(rv, axis=1).mean(), 0.02)
    return np.stack([ang * rad / rep, along / rep], 1).astype(np.float32), 2 * np.pi * rad / rep


def split_uv(S, V, F, owner):
    """per triangle chart = its majority owner; duplicate vertices where charts or angle wraps meet"""
    keymap = {}; src = []; uv = []; tri_out = []
    uvs = {}; wrapw = {}
    for o in np.unique(owner): uvs[o], wrapw[o] = chart_uv(S.P[o], V)
    for t, tri in enumerate(F):
        c = list(owner[tri]); ch = max(set(c), key=c.count)
        u = uvs[ch][tri].copy(); W = wrapw[ch]
        if u[:, 0].max() - u[:, 0].min() > W * 0.5: u[u[:, 0] < 0, 0] += W
        out = []
        for k in range(3):
            key = (int(tri[k]), int(ch), round(float(u[k, 0]), 4), round(float(u[k, 1]), 4))
            if key not in keymap: keymap[key] = len(src); src.append(int(tri[k])); uv.append(u[k])
            out.append(keymap[key])
        tri_out.append(out)
    return np.array(src), np.array(uv, np.float32), np.array(tri_out, np.int64)


# ======================= spider (built at giant scale; small ones are scaled down in the game) =======================
SP_LEGS = [  # angle from forward, femur, lower leg (giant scale, metres): legs I and IV longest
    (0.62, 1.05, 1.55), (1.2, 0.95, 1.4), (1.95, 0.9, 1.36), (2.5, 1.12, 1.62)]
SP_BODY_Y = 0.62


def spider(tris=5200):
    S = Sculpt(); y0 = SP_BODY_Y
    S.bone('root', None, (0, 0, 0)); S.bone('body', 'root', (0, y0, 0.1)); S.bone('abd', 'body', (0, y0 + 0.05, -0.25))
    k = 0.05
    # prosoma: low domed carapace with a raised eye mound (wolf spider / tarantula)
    S.ell((0, y0, 0.18), (0.34, 0.2, 0.4), 'body', 'carapace', LAYER['bark'], 0, 0.9)
    S.ell((0, y0 + 0.13, 0.36), (0.17, 0.12, 0.17), 'body', 'carapace', LAYER['bark'], 0.06, 0.9)
    S.ell((0, y0 - 0.12, 0.16), (0.26, 0.1, 0.3), 'body', 'under', LAYER['bark'], 0.06, 0.9)
    # eyes: two big forward eyes, a row of small ones, a pair on top (wolf spider arrangement)
    for s in (1, -1):
        S.sph((s * 0.075, y0 + 0.2, 0.56), 0.055, 'body', 'eye', LAYER['white'], 0.01)
        S.sph((s * 0.16, y0 + 0.15, 0.5), 0.035, 'body', 'eye', LAYER['white'], 0.008)
        S.sph((s * 0.06, y0 + 0.09, 0.6), 0.025, 'body', 'eye', LAYER['white'], 0.006)
        S.sph((s * 0.1, y0 + 0.27, 0.42), 0.04, 'body', 'eye', LAYER['white'], 0.008)
        # chelicerae and fangs
        S.cone((s * 0.075, y0 + 0.02, 0.55), (s * 0.07, y0 - 0.25, 0.72), 0.09, 0.06, 'body', 'carapace', LAYER['bark'], 0.04, 0.7)
        S.cone((s * 0.07, y0 - 0.25, 0.72), (s * 0.03, y0 - 0.4, 0.66), 0.035, 0.008, 'body', 'fang', LAYER['white'], 0.01)
        # pedipalps
        S.cone((s * 0.14, y0 - 0.05, 0.5), (s * 0.24, y0 + 0.08, 0.75), 0.05, 0.04, 'body', 'leg', LAYER['hay'], 0.03, 0.6)
        S.cone((s * 0.24, y0 + 0.08, 0.75), (s * 0.27, y0 - 0.35, 0.92), 0.04, 0.03, 'body', 'leg', LAYER['hay'], 0.02, 0.6)
    # pedicel and opisthosoma: a bulbous, hairy abdomen raised behind
    S.cone((0, y0, -0.15), (0, y0 + 0.05, -0.35), 0.09, 0.1, 'abd', 'under', LAYER['bark'], 0.04)
    S.ell((0, y0 + 0.2, -0.85), (0.46, 0.42, 0.6), 'abd', 'abdomen', LAYER['hay'], 0.08, 0.8)
    S.cone((0, y0 + 0.05, -1.38), (0, y0 - 0.02, -1.5), 0.08, 0.04, 'abd', 'under', LAYER['bark'], 0.03)
    legs = []
    for s, side in ((1, 'L'), (-1, 'R')):
        for i, (ang, lf, lt) in enumerate(SP_LEGS):
            out = A(s * math.sin(ang), 0, math.cos(ang))
            hip = A(0, y0 - 0.02, 0.18) + out * A(0.27, 0, 0.3)
            knee = hip + out * lf * 0.77 + A(0, lf * 0.64, 0)  # femur rises ~40 degrees to the high patella
            fh = math.sqrt(max(lt * lt - knee[1] ** 2, 0.04))
            foot = A(knee[0], 0.0, knee[2]) + out * fh
            nm = f'{side}{i}'
            S.bone(nm + 'a', 'body', hip); S.bone(nm + 'b', nm + 'a', knee)
            th = 0.085 if i in (0, 3) else 0.075
            S.cone(hip, knee, th, th * 0.85, nm + 'a', 'leg', LAYER['hay'], 0.05, 0.5)  # femur
            S.sph(knee, th * 0.92, nm + 'b', 'band', LAYER['hay'], 0.03)  # patella
            mid = knee + (foot - knee) * 0.55
            S.cone(knee, mid, th * 0.85, th * 0.62, nm + 'b', 'leg', LAYER['hay'], 0.03, 0.5)  # tibia
            S.cone(mid, foot + A(0, 0.03, 0), th * 0.6, th * 0.35, nm + 'b', 'leg', LAYER['hay'], 0.02, 0.5)  # metatarsus + tarsus
            S.sph(mid, th * 0.66, nm + 'b', 'band', LAYER['hay'], 0.02)
            legs.append(dict(name=nm, hip=hip.tolist(), knee=knee.tolist(), foot=foot.tolist(), lf=lf, lt=float(np.linalg.norm(foot - knee))))
    V, F = S.mesh(0.014, tris, 'spider')
    owner, si, sw = S.attrs(V, 0.06)
    return S, V, F, owner, si, sw, dict(legs=legs)


# ======================= tree-ent =======================
def ent():
    S = Sculpt()
    S.bone('root', None, (0, 0, 0)); S.bone('hips', 'root', (0, 1.3, 0)); S.bone('trunk', 'hips', (0, 2.6, 0)); S.bone('crown', 'trunk', (0, 3.9, 0))
    bk = LAYER['bark']
    # a squat gnarled oak bole (after the Major Oak): wide flared base, burls, a split crown
    S.cone((0, 1.0, 0), (0, 2.6, 0.04), 0.62, 0.52, 'hips', 'bark', bk, 0, 1.2)
    S.cone((0, 2.6, 0.04), (0, 3.9, -0.04), 0.52, 0.42, 'trunk', 'bark', bk, 0.25, 1.2)
    S.cone((0, 3.9, -0.04), (0.25, 4.9, -0.1), 0.38, 0.2, 'crown', 'bark', bk, 0.2, 1.0)
    S.cone((0, 3.9, -0.04), (-0.3, 4.8, 0.05), 0.34, 0.18, 'crown', 'bark', bk, 0.2, 1.0)
    S.cone((0, 3.9, -0.04), (0.05, 4.95, -0.45), 0.3, 0.14, 'crown', 'bark', bk, 0.2, 1.0)
    rng = np.random.default_rng(7)
    for i in range(9):
        a = rng.random() * 6.28; y = 1.4 + rng.random() * 2.3
        r = 0.48 if y < 2.6 else 0.42
        S.sph((math.sin(a) * r * 0.95, y, math.cos(a) * r * 0.95), 0.12 + rng.random() * 0.1, 'hips' if y < 2.6 else 'trunk', 'bark', bk, 0.08, 0.8)
    # the face in the bark: a heavy brow, sunken glowing eyes, a split mouth (Rackham's tree faces)
    S.cone((-0.3, 3.38, 0.38), (0.3, 3.38, 0.38), 0.13, 0.13, 'trunk', 'bark', bk, 0.1, 0.8)
    for s in (1, -1):
        S.sph((s * 0.17, 3.2, 0.5), 0.12, 'trunk', 'bark', bk, 0.05, op='sub')
        S.sph((s * 0.17, 3.2, 0.4), 0.06, 'trunk', 'glow', LAYER['white'], 0.01)
    S.ell((0, 2.85, 0.52), (0.18, 0.05, 0.12), 'trunk', 'bark', bk, 0.04, op='sub')
    S.cone((0, 3.15, 0.5), (0, 2.98, 0.6), 0.07, 0.05, 'trunk', 'bark', bk, 0.05, 0.6)
    # root legs: thick roots splaying into feet with toe roots
    for s, nm in ((1, 'l'), (-1, 'r')):
        hip = A(s * 0.32, 1.15, 0); knee = A(s * 0.52, 0.55, 0.05); foot = A(s * 0.62, 0.05, 0.12)
        S.bone(nm + 'Leg', 'hips', hip); S.bone(nm + 'Foot', nm + 'Leg', knee)
        S.cone(hip, knee, 0.34, 0.27, nm + 'Leg', 'bark', bk, 0.18, 0.9)
        S.cone(knee, foot, 0.27, 0.2, nm + 'Foot', 'bark', bk, 0.1, 0.9)
        for a in (-0.7, 0.0, 0.7, 2.5):
            d = A(math.sin(a) * s * 0.8 + s * 0.25, 0, math.cos(a))
            S.cone(foot + A(0, 0.05, 0), foot + d * 0.55 + A(0, -0.02, 0), 0.14, 0.05, nm + 'Foot', 'root', bk, 0.07, 0.7)
    # branch arms: from the shoulders, gnarled limbs ending in twig fingers; modelled hanging, raised when it sleeps
    arms = {}
    for s, nm in ((1, 'l'), (-1, 'r')):
        sh = A(s * 0.42, 3.55, 0); el = A(s * 0.95, 2.6, 0.08); wr = A(s * 1.15, 1.55, 0.2)
        S.bone(nm + 'Arm', 'trunk', sh); S.bone(nm + 'Fore', nm + 'Arm', el)
        S.cone(sh + A(-s * 0.15, 0.05, 0), el, 0.26, 0.19, nm + 'Arm', 'bark', bk, 0.15, 0.9)
        S.sph(el, 0.2, nm + 'Fore', 'bark', bk, 0.06, 0.8)
        S.cone(el, wr, 0.19, 0.12, nm + 'Fore', 'bark', bk, 0.06, 0.8)
        for a in (-0.6, -0.15, 0.3, 0.8):
            d = A(s * math.sin(a) * 0.35 + s * 0.1, -0.85, math.cos(a) * 0.35 + 0.1)
            S.cone(wr, wr + d * 0.62, 0.08, 0.025, nm + 'Fore', 'twig', bk, 0.05, 0.5)
        arms[nm] = dict(shoulder=sh.tolist(), elbow=el.tolist(), wrist=wr.tolist())
    V, F = S.mesh(0.028, 5000, 'ent')
    owner, si, sw = S.attrs(V, 0.18)
    return S, V, F, owner, si, sw, dict(arms=arms, crown=[0, 4.7, -0.1])


# ======================= dragon =======================
def dragon():
    S = Sculpt(); sc = LAYER['slate']; bel = LAYER['planks']
    S.bone('root', None, (0, 0, 0)); S.bone('body', 'root', (0, 2.0, 0.9)); S.bone('hips', 'body', (0, 1.95, -1.1))
    # torso: deep chest, belly plates, narrower loins (crocodile / big-cat mass carried high)
    S.ell((0, 2.05, 0.6), (0.85, 0.85, 1.25), 'body', 'scale', sc, 0, 1.3)
    S.ell((0, 1.95, -1.0), (0.72, 0.72, 1.0), 'hips', 'scale', sc, 0.4, 1.3)
    S.ell((0, 1.55, 0.2), (0.62, 0.45, 1.5), 'body', 'belly', bel, 0.3, 0.8, axis=(0, 0, 1))
    # neck chain
    prev = A(0, 2.45, 1.6); nprev = 'body'; r = 0.5
    necks = []
    for i in range(5):
        p = prev + A(0, 0.38 - i * 0.03, 0.42)
        nm = f'neck{i}'; S.bone(nm, nprev, prev)
        S.cone(prev, p, r, r * 0.86, nm, 'scale', sc, 0.18, 1.0)
        S.ell(prev + (p - prev) * 0.5 + A(0, -r * 0.55, 0.05), (r * 0.55, r * 0.35, 0.3), nm, 'belly', bel, 0.12, 0.6)
        S.cone(prev + A(0, r * 0.8, 0), prev + A(0, r * 0.8 + 0.28, -0.12), 0.07, 0.015, nm, 'spike', LAYER['white'], 0.04)
        necks.append(prev.tolist()); prev = p; nprev = nm; r *= 0.86
    hb = prev; S.bone('head', nprev, hb)
    # head: long crocodilian skull, brow ridges, back-swept horns, a hinged jaw
    S.ell(hb + A(0, 0.08, 0.35), (0.3, 0.27, 0.45), 'head', 'scale', sc, 0.1, 0.7)
    S.cone(hb + A(0, 0.08, 0.45), hb + A(0, 0.0, 1.15), 0.24, 0.13, 'head', 'scale', sc, 0.1, 0.6)
    for s in (1, -1):
        S.cone(hb + A(s * 0.18, 0.26, 0.38), hb + A(s * 0.13, 0.2, 0.85), 0.07, 0.04, 'head', 'scale', sc, 0.06, 0.5)
        S.cone(hb + A(s * 0.17, 0.3, 0.12), hb + A(s * 0.35, 0.55, -0.55), 0.08, 0.015, 'head', 'horn', LAYER['white'], 0.04, 0.6)
        S.cone(hb + A(s * 0.24, 0.12, 0.1), hb + A(s * 0.42, 0.18, -0.35), 0.05, 0.01, 'head', 'horn', LAYER['white'], 0.03, 0.6)
        S.sph(hb + A(s * 0.2, 0.2, 0.62), 0.05, 'head', 'eye', LAYER['white'], 0.01)
        S.sph(hb + A(s * 0.06, 0.08, 1.2), 0.03, 'head', 'scale', sc, 0.01, op='sub')
        for t in range(4): S.cone(hb + A(s * 0.17, -0.06, 0.6 + t * 0.15), hb + A(s * 0.17, -0.16, 0.62 + t * 0.15), 0.025, 0.006, 'head', 'tooth', LAYER['white'], 0.005)
    jb = hb + A(0, -0.12, 0.3); S.bone('jaw', 'head', jb)
    S.cone(jb, jb + A(0, -0.06, 0.8), 0.2, 0.1, 'jaw', 'belly', bel, 0.05, 0.6)
    # tail chain with dorsal spikes, ending in a spade
    prev = A(0, 2.0, -1.9); tp = 'hips'; r = 0.55; tails = []
    for i in range(6):
        p = prev + A(0, -0.13 + i * 0.01, -0.72)
        nm = f'tail{i}'; S.bone(nm, tp, prev)
        S.cone(prev, p, r, r * 0.74, nm, 'scale', sc, 0.15, 1.0)
        S.cone(prev + A(0, r * 0.85, 0), prev + A(0, r * 0.85 + 0.3 * (1 - i / 7), -0.15), 0.07 * (1 - i / 9), 0.012, nm, 'spike', LAYER['white'], 0.04)
        tails.append(prev.tolist()); prev = p; tp = nm; r *= 0.74
    S.ell(prev + A(0, 0, -0.18), (0.28, 0.04, 0.26), tp, 'spike', LAYER['white'], 0.04)
    # dorsal spikes along the back
    for z in np.linspace(1.3, -1.7, 7): S.cone(A(0, 2.85 - abs(z) * 0.05, z), A(0, 3.25 - abs(z) * 0.08, z - 0.15), 0.1, 0.015, 'body' if z > -0.2 else 'hips', 'spike', LAYER['white'], 0.05)
    # legs: front pair under the shoulders, hind pair heavier (posture of a high-walking crocodile)
    legs = {}
    for s, nm in ((1, 'l'), (-1, 'r')):
        for fb, zz, bone0, th in (('F', 1.05, 'body', 0.28), ('B', -1.25, 'hips', 0.34)):
            hip = A(s * 0.62, 1.95, zz); knee = A(s * 0.78, 1.05, zz + (0.35 if fb == 'B' else -0.12)); foot = A(s * 0.8, 0.12, zz + (0.02 if fb == 'B' else 0.15))
            u, l = nm + fb + 'u', nm + fb + 'l'
            S.bone(u, bone0, hip); S.bone(l, u, knee)
            S.ell(hip + (knee - hip) * 0.35, (th * 1.4, th * 1.9, th * 1.6), u, 'scale', sc, 0.2, 0.8, axis=(0, 1, 0))
            S.cone(hip, knee, th * 1.05, th * 0.75, u, 'scale', sc, 0.15, 0.8)
            S.cone(knee, foot, th * 0.75, th * 0.55, l, 'scale', sc, 0.1, 0.8)
            S.ell(foot + A(0, 0.0, 0.15), (th * 0.75, th * 0.35, th * 0.9), l, 'scale', sc, 0.08, 0.6)
            for a in (-0.45, 0.0, 0.45): S.cone(foot + A(math.sin(a) * th * 0.6, -0.02, 0.3), foot + A(math.sin(a) * th * 0.9, -0.08, 0.5), 0.05, 0.01, l, 'horn', LAYER['white'], 0.02)
            legs[nm + fb] = dict(hip=hip.tolist(), knee=knee.tolist(), foot=foot.tolist())
    # wing arms (bat-like: humerus, forearm, a hand of long fingers; the membrane is added as cloth)
    wings = {}
    for s, nm in ((1, 'l'), (-1, 'r')):
        sh = A(s * 0.55, 2.75, 0.95); el = A(s * 1.65, 3.6, 0.15); wr = A(s * 3.1, 3.15, -0.3)
        S.bone(nm + 'W1', 'body', sh); S.bone(nm + 'W2', nm + 'W1', el); S.bone(nm + 'W3', nm + 'W2', wr)
        S.cone(sh, el, 0.2, 0.13, nm + 'W1', 'scale', sc, 0.12, 0.8)
        S.cone(el, wr, 0.13, 0.08, nm + 'W2', 'scale', sc, 0.06, 0.8)
        S.cone(wr, wr + A(s * 0.08, 0.32, 0.18), 0.07, 0.015, nm + 'W3', 'horn', LAYER['white'], 0.03)  # thumb claw
        tips = [wr + A(s * 2.2, 0.85, -0.2), wr + A(s * 2.4, -0.25, -0.9), wr + A(s * 1.7, -1.0, -1.7), wr + A(s * 0.8, -1.35, -2.4)]
        for i, t in enumerate(tips):
            S.bone(nm + 'F' + str(i), nm + 'W3', wr)
            S.cone(wr + (t - wr) * 0.04, t, 0.07, 0.02, nm + 'F' + str(i), 'finger', sc, 0.0, 0.6)
        wings[nm] = dict(shoulder=sh.tolist(), elbow=el.tolist(), wrist=wr.tolist(), tips=[t.tolist() for t in tips])
    V, F = S.mesh(0.035, 8200, 'dragon')
    owner, si, sw = S.attrs(V, 0.12)
    return S, V, F, owner, si, sw, dict(necks=necks, tails=tails, legs=legs, wings=wings, head=hb.tolist(), jaw=jb.tolist())


ZONES = ['carapace', 'under', 'abdomen', 'leg', 'band', 'eye', 'fang', 'bark', 'root', 'twig', 'glow', 'scale', 'belly', 'spike', 'horn', 'tooth', 'finger', 'membrane']


def export(builders):
    blob = bytearray(); toc = {}
    def put(arr, dt):
        nonlocal blob
        a = np.ascontiguousarray(arr, dtype=dt).ravel(); off = len(blob); blob += a.tobytes()
        while len(blob) % 4: blob += b'\0'
        return [off, a.size, np.dtype(dt).name]
    for name, fn in builders:
        S, V, F, owner, si, sw, extra = fn()
        src, UV, F2 = split_uv(S, V, F, owner)
        N = vertex_normals(V, F)
        ao = vertex_ao(V, F, N, rays=24, dist=0.6 if not name.startswith('spider') else 0.35)
        zone = np.array([ZONES.index(S.P[o]['zone']) for o in owner], np.uint8)
        layer = np.array([S.P[o]['layer'] for o in owner], np.uint8)
        bn = [b[0] for b in S.bones]
        toc[name] = {'count': len(src), 'bones': [[b[0], b[1], b[2].tolist()] for b in S.bones], 'extra': extra,
                     'pos': put(V[src], np.float32), 'uv': put(UV, np.float32), 'src': put(src, np.uint16), 'index': put(F2, np.uint16),
                     'zone': put(zone[src], np.uint8), 'layer': put(layer[src], np.uint8), 'ao': put(np.clip(ao[src] * 255, 0, 255), np.uint8),
                     'si': put(si[src], np.uint8), 'sw': put(sw[src], np.uint8)}
        log(name, 'export', len(src), 'verts', len(F2), 'tris', len(bn), 'bones')
    # written under temporary names, checked, then swapped in so the dev server never serves a half-written pair
    tj, tb = OUT + 'monsters_next.json', OUT + 'monsters_next.bin'
    open(tb, 'wb').write(bytes(blob)); json.dump({'meshes': toc, 'zones': ZONES}, open(tj, 'w'))
    chk = json.load(open(tj)); size = os.path.getsize(tb)
    for m in chk['meshes'].values():
        for k in ('pos', 'uv', 'src', 'index', 'zone', 'layer', 'ao', 'si', 'sw'):
            off, n, dt = m[k]; assert off % np.dtype(dt).itemsize == 0 and off + n * np.dtype(dt).itemsize <= size, (k, off, n)
    os.replace(tb, OUT + 'monsters.bin'); os.replace(tj, OUT + 'monsters.json')
    log('wrote', len(blob))


if __name__ == '__main__':
    bpy.ops.wm.read_factory_settings(use_empty=True)
    B = {'spider': spider, 'spiderS': lambda: spider(2600), 'ent': ent, 'dragon': dragon}
    which = sys.argv[1].split(',') if len(sys.argv) > 1 else list(B)
    export([(n, B[n]) for n in which])
