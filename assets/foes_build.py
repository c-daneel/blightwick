"""Humanoid foes for Blightwick: goblin, skeleton, dwarf, imp, demon, ogre.
Each has its own joint table (same 15 bone names as the human rig, so the game's animations drive it),
a distance-field sculpt whose parts carry a paint region and optionally a pinned bone, Blender automatic
weights in an A-pose, a rest-pose bake, cylinder UV charts and a painted atlas (R detail, G region*16+8, B gloss).
Output: blightwick/chars/foes.json + foes.bin + foe_<kind>.png"""
import sys, os, json, math, time
import numpy as np
sys.path.insert(0, os.path.dirname(__file__))
import charsdf as C
from char_build import grid_mesh, to_blender, decimate, mesh_arrays, top4, vertex_normals, vertex_ao, dilate, BONES, BI, log, activate
import bpy
from mathutils import Vector
import cv2

OUT = '/home/claude/blightwick/chars/'
TS = 1024
REG = dict(skin=0, hair=1, body=2, arms=3, fore=4, legs=5, legs2=6, feet=7, leather=8, metal=9, brass=10, lips=11, stubble=12, brow=13, iris=14, eyewhite=15)
GLOSS = {0: 0.2, 1: 0.2, 2: 0.04, 3: 0.12, 4: 0.04, 5: 0.05, 6: 0.05, 7: 0.3, 8: 0.35, 9: 0.75, 10: 0.7, 11: 0.35, 12: 0.15, 13: 0.15, 14: 0.7, 15: 0.6}
S, E, RC, RB = C.sd_sphere, C.sd_ellipsoid, C.sd_round_cone, C.sd_round_box


class Sculpt:
    def __init__(self, J):
        self.J = J; self.ops = []; self.grp = {}; self.eyes = []; self.skin = 1.0; self.wart = 0.0
    def add(self, chain, k, reg, fn, pin=None, det=0.0, grp=None):
        if grp: self.grp[len(self.ops)] = grp
        self.ops.append(('add', chain, k, reg, fn, pin, det)); return self
    def eye(self, c, r, kind='slit', k=0.004):
        """an eyeball sitting in its socket; kind: slit (cat pupil), round (iris + pupil), blank"""
        self.eyes.append((np.array(c, np.float32), r, kind))
        return self.add('core', k, REG['eyewhite'], lambda P: S(P, c, r))
    def sub(self, chain, k, fn, dark=True):
        self.ops.append(('sub', chain, k, None, fn, None, dark)); return self
    def limb(self, side_fn):
        """add the same parts to both sides: side_fn(s, chain_arm, chain_leg)"""
        side_fn(1, 'armL', 'legL'); side_fn(-1, 'armR', 'legR')
    def sdf(self, P, pose='A'):
        d = np.full(len(P), 1e3, np.float32); cache = {}
        for op, ch, k, reg, fn, pin, det in self.ops:
            if ch not in cache: cache[ch] = C.chain_xform(P, ch, self.J, True) if pose == 'A' else P
            v = fn(cache[ch]).astype(np.float32)
            d = C.smin(d, v, k) if op == 'add' else C.smax(d, -v, k)
        return d
    def owner(self, P, pose='rest'):
        """index of the add-part that owns each point, and distance to every 'sub' part (for darkening)"""
        best = np.full(len(P), 1e3, np.float32); idx = np.zeros(len(P), np.int32); dsub = np.full(len(P), 1e3, np.float32); cache = {}
        for i, (op, ch, k, reg, fn, pin, det) in enumerate(self.ops):
            if ch not in cache: cache[ch] = C.chain_xform(P, ch, self.J, True) if pose == 'A' else P
            v = fn(cache[ch]).astype(np.float32)
            if op == 'add': m = v < best; best[m] = v[m]; idx[m] = i
            else: dsub = np.minimum(dsub, v)
        return idx, dsub


def grid_fast(sdf, lo, hi, step, cf=4):
    """coarse lattice first; the fine lattice is evaluated only in cells near the surface"""
    from skimage.measure import marching_cubes
    lo = np.array(lo, np.float32); hi = np.array(hi, np.float32); cs = step * cf
    cn = [int(math.ceil((hi[i] - lo[i]) / cs)) + 1 for i in range(3)]
    ax = [lo[i] + np.arange(cn[i]) * cs for i in range(3)]
    X, Y, Z = np.meshgrid(*ax, indexing='ij'); Pc = np.stack([X.ravel(), Y.ravel(), Z.ravel()], 1).astype(np.float32)
    dc = np.concatenate([sdf(Pc[i:i + 400000]) for i in range(0, len(Pc), 400000)]).reshape(cn)
    thr = cs * 2.2
    corner = np.minimum.reduce([np.abs(dc[a:cn[0] - 1 + a, b:cn[1] - 1 + b, c:cn[2] - 1 + c]) for a in (0, 1) for b in (0, 1) for c in (0, 1)])
    act = corner < thr
    import scipy.ndimage as nd
    act = nd.binary_dilation(act, iterations=1)
    fn = [(cn[i] - 1) * cf + 1 for i in range(3)]
    vol = nd.zoom(dc, [(fn[i] - 1) / (cn[i] - 1) for i in range(3)], order=1, grid_mode=False)[:fn[0], :fn[1], :fn[2]]
    m = np.zeros(fn, bool)
    rep = act.repeat(cf, 0).repeat(cf, 1).repeat(cf, 2)
    m[:rep.shape[0], :rep.shape[1], :rep.shape[2]] |= rep
    m[1:, :, :] |= m[:-1, :, :]; m[:, 1:, :] |= m[:, :-1, :]; m[:, :, 1:] |= m[:, :, :-1]
    idx = np.argwhere(m); P = (lo + idx * step).astype(np.float32)
    out = np.concatenate([sdf(P[i:i + 300000]) for i in range(0, len(P), 300000)])
    vol[idx[:, 0], idx[:, 1], idx[:, 2]] = out
    v, f, _, _ = marching_cubes(vol, 0.0, spacing=(step, step, step))
    return (v + lo).astype(np.float32), f.astype(np.int64), len(P)


def ud_tri(P, a, b, c):
    """unsigned distance to a triangle (after Inigo Quilez)"""
    a, b, c = (np.asarray(v, np.float32) for v in (a, b, c))
    ba, cb, ac = b - a, c - b, a - c; pa, pb, pc = P - a, P - b, P - c; nor = np.cross(ba, ac)
    sg = np.sign(pa @ np.cross(ba, nor)) + np.sign(pb @ np.cross(cb, nor)) + np.sign(pc @ np.cross(ac, nor))
    d2 = lambda v: np.sum(v * v, axis=-1)
    e = np.minimum(np.minimum(d2(ba * np.clip((pa @ ba) / (ba @ ba), 0, 1)[:, None] - pa), d2(cb * np.clip((pb @ cb) / (cb @ cb), 0, 1)[:, None] - pb)), d2(ac * np.clip((pc @ ac) / (ac @ ac), 0, 1)[:, None] - pc))
    f = (pa @ nor) ** 2 / (nor @ nor)
    return np.sqrt(np.where(sg < 2, e, f))


def wing(sc, s, root, elbow, tips, thick, br, mreg, breg, grp):
    """a bat wing on the back: an arm bone to a wrist, finger bones out to the tips, and a scalloped membrane between them"""
    X = lambda p: (s * p[0], p[1], p[2])
    R, E, Ts = X(root), X(elbow), [X(t) for t in tips]
    sc.add('core', 0.01, breg, lambda P: RC(P, R, E, br, br * 0.8), pin='chest', grp=grp)
    for t in Ts: sc.add('core', 0.006, breg, lambda P, t=t: RC(P, E, t, br * 0.7, br * 0.25), pin='chest', grp=grp)
    pts = Ts + [R]
    for i in range(len(pts) - 1):
        a, b = np.array(pts[i]), np.array(pts[i + 1])
        mid = (a + b) / 2; out = mid - np.array(E); out /= np.linalg.norm(out); L = np.linalg.norm(b - a)
        cut = tuple(mid + out * L * 0.42); rc = L * 0.5
        sc.add('core', 0.004, mreg, lambda P, a=tuple(a), b=tuple(b), cut=cut, rc=rc: C.smax(ud_tri(P, E, a, b) - thick, rc - nlen3(P - np.array(cut, np.float32)), 0.01), pin='chest', grp=grp)


def nlen3(v):
    return np.sqrt(np.sum(v * v, axis=-1))


def joints(**k):
    J = dict(k); J['hipY'] = J['thighY']; return J


def bone_table(J):
    sh, thx = J['sh'], J['thx']
    rel = {'root': (0, 0, 0), 'hips': (0, J['hipsY'], 0), 'spine': (0, J['spineY'] - J['hipsY'], 0), 'chest': (0, J['chestY'] - J['spineY'], 0), 'head': (0, J['neckY'] - J['chestY'], 0),
           'lUA': (sh, J['shoulderY'] - J['chestY'], 0), 'lFA': (0, J['elbowY'] - J['shoulderY'], 0), 'lHand': (0, J['wristY'] - J['elbowY'], 0),
           'rUA': (-sh, J['shoulderY'] - J['chestY'], 0), 'rFA': (0, J['elbowY'] - J['shoulderY'], 0), 'rHand': (0, J['wristY'] - J['elbowY'], 0),
           'lTh': (thx, J['thighY'] - J['hipsY'], 0), 'lSh': (0, J['kneeY'] - J['thighY'], 0), 'rTh': (-thx, J['thighY'] - J['hipsY'], 0), 'rSh': (0, J['kneeY'] - J['thighY'], 0)}
    par = {'root': -1, 'hips': 0, 'spine': 1, 'chest': 2, 'head': 3, 'lUA': 3, 'lFA': 5, 'lHand': 6, 'rUA': 3, 'rFA': 8, 'rHand': 9, 'lTh': 1, 'lSh': 11, 'rTh': 1, 'rSh': 13}
    return [[b, par[b], [round(float(v), 4) for v in rel[b]]] for b in BONES]


def apose_bones(J):
    def rot(p, piv, ang):
        d = np.array(p, float) - piv; c, s = math.cos(ang), math.sin(ang)
        return (piv + np.array([d[0] * c - d[1] * s, d[0] * s + d[1] * c, d[2]])).tolist()
    sh, thx = J['sh'], J['thx']; out = {}
    out['hips'] = ([0, J['hipsY'], 0], [0, J['spineY'], 0]); out['spine'] = ([0, J['spineY'], 0], [0, J['chestY'], 0])
    out['chest'] = ([0, J['chestY'], 0], [0, J['neckY'], 0]); out['head'] = ([0, J['neckY'], 0], [0, J['headTop'], J.get('headZ', 0.0) + 0.02])
    for s, p in ((1, 'l'), (-1, 'r')):
        piv = np.array([s * sh, J['shoulderY'], 0]); a = s * C.ARM_A
        P0, P1, P2, P3 = [s * sh, J['shoulderY'], 0], [s * sh, J['elbowY'], 0], [s * sh, J['wristY'], 0], [s * (sh + 0.01), J['handTip'], 0.015]
        out[p + 'UA'] = (rot(P0, piv, a), rot(P1, piv, a)); out[p + 'FA'] = (rot(P1, piv, a), rot(P2, piv, a)); out[p + 'Hand'] = (rot(P2, piv, a), rot(P3, piv, a))
        piv = np.array([s * thx, J['thighY'], 0]); a = s * C.LEG_A
        out[p + 'Th'] = (rot([s * thx, J['thighY'], 0], piv, a), rot([s * thx, J['kneeY'], 0], piv, a)); out[p + 'Sh'] = (rot([s * thx, J['kneeY'], 0], piv, a), rot([s * thx, J['ankleY'], 0.03], piv, a))
    return out


def weights(ob, J, K=10.0):
    for v in ob.data.vertices: v.co *= K
    arm = bpy.data.armatures.new('rig'); ao = bpy.data.objects.new('rig', arm); bpy.context.scene.collection.objects.link(ao)
    activate(ao); bpy.ops.object.mode_set(mode='EDIT')
    par = {'spine': 'hips', 'chest': 'spine', 'head': 'chest', 'lUA': 'chest', 'rUA': 'chest', 'lFA': 'lUA', 'rFA': 'rUA', 'lHand': 'lFA', 'rHand': 'rFA', 'lTh': 'hips', 'rTh': 'hips', 'lSh': 'lTh', 'rSh': 'rTh'}
    jt = apose_bones(J)
    for name, (h, t) in jt.items(): eb = arm.edit_bones.new(name); eb.head = Vector(h) * K; eb.tail = Vector(t) * K
    for name, p in par.items(): arm.edit_bones[name].parent = arm.edit_bones[p]
    bpy.ops.object.mode_set(mode='OBJECT')
    for o in bpy.context.scene.objects: o.select_set(False)
    ob.select_set(True); ao.select_set(True); bpy.context.view_layer.objects.active = ao
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    nv = len(ob.data.vertices); W = np.zeros((nv, len(BONES)), np.float32)
    gi = {g.index: BI[g.name] for g in ob.vertex_groups}
    for v in ob.data.vertices:
        for g in v.groups: W[v.index, gi[g.group]] = g.weight
    for v in ob.data.vertices: v.co /= K
    # strays: nearest bone segment
    bad = W.sum(1) < 1e-4
    if bad.any():
        V = np.array([tuple(ob.data.vertices[i].co) for i in np.where(bad)[0]])
        segs = [(BI[n], np.array(h), np.array(t)) for n, (h, t) in jt.items()]
        for k, i in enumerate(np.where(bad)[0]):
            p = V[k]; best = min(segs, key=lambda s: np.linalg.norm(p - (s[1] + np.clip((p - s[1]) @ (s[2] - s[1]) / ((s[2] - s[1]) @ (s[2] - s[1])), 0, 1) * (s[2] - s[1]))))
            W[i, best[0]] = 1
    return W / W.sum(1, keepdims=True), int(bad.sum())


def lbs_rest(V, W, J):
    out = np.zeros_like(V); tot = np.zeros(len(V), np.float32)
    chains = {'core': ['root', 'hips', 'spine', 'chest', 'head'], 'armL': ['lUA', 'lFA', 'lHand'], 'armR': ['rUA', 'rFA', 'rHand'], 'legL': ['lTh', 'lSh'], 'legR': ['rTh', 'rSh']}
    for ch, bl in chains.items():
        w = W[:, [BI[b] for b in bl]].sum(1); out += C.chain_xform(V, ch, J, True) * w[:, None]; tot += w
    return out / np.maximum(tot, 1e-6)[:, None]


def save_atomic(path, data=None, img=None, js=None):
    """write under a temporary name, then swap in, so the dev server never serves half a file"""
    tmp = path[:-4] + '.tmp' + path[-4:]
    if img is not None:
        import cv2; cv2.imwrite(tmp, img)
    elif js is not None: json.dump(js, open(tmp, 'w'))
    else: open(tmp, 'wb').write(data)
    os.replace(tmp, path)


RECT = {'head': (0, 0.5, 0.5, 0.5), 'torso': (0.5, 0.5, 0.5, 0.5), 'armL': (0, 0.25, 0.25, 0.25), 'armR': (0.25, 0.25, 0.25, 0.25), 'legL': (0.5, 0.25, 0.25, 0.25), 'legR': (0.75, 0.25, 0.25, 0.25)}
EXTRA = (0, 0, 1, 0.25)
CHART_OF = {'root': 'torso', 'hips': 'torso', 'spine': 'torso', 'chest': 'torso', 'head': 'head', 'lUA': 'armL', 'lFA': 'armL', 'lHand': 'armL', 'rUA': 'armR', 'rFA': 'armR', 'rHand': 'armR', 'lTh': 'legL', 'lSh': 'legL', 'rTh': 'legR', 'rSh': 'legR'}


def chart_frames(V, F, tri_ch, J):
    """per chart: a vertical cylinder fitted to its vertices (regular charts), or a best-fit plane (extra groups)"""
    fr = {}
    for ch in set(tri_ch):
        vi = np.unique(F[np.array([c == ch for c in tri_ch])].ravel()); P = V[vi]
        if ch in RECT:
            cx = 0.0 if ch in ('head', 'torso') else float(np.median(P[:, 0]))
            cz = J.get('headZ', 0.0) if ch == 'head' else float(np.median(P[:, 2]))
            fr[ch] = ('cyl', cx, cz, float(P[:, 1].min()) - 0.01, float(P[:, 1].max()) + 0.01)
        else:
            c = P.mean(0); u, sv, vt = np.linalg.svd(P - c, full_matrices=False)
            e1, e2 = vt[0], vt[1]; a = (P - c) @ e1; b = (P - c) @ e2
            fr[ch] = ('pla', c, e1, e2, float(a.min()), float(a.max()), float(b.min()), float(b.max()))
    ex = sorted(k for k in fr if k not in RECT)
    slots = {k: (EXTRA[0] + i / max(len(ex), 1), EXTRA[1], 1 / max(len(ex), 1), EXTRA[3]) for i, k in enumerate(ex)}
    return fr, slots


def chart_uv(P, ch, fr, slots):
    f = fr[ch]
    if f[0] == 'cyl':
        _, cx, cz, y0, y1 = f
        if ch in ('head', 'torso'): a = np.arctan2(P[:, 0] - cx, P[:, 2] - cz)          # seam at the back
        elif ch.endswith('L'): a = np.arctan2(P[:, 2] - cz, -(P[:, 0] - cx))             # seam on the inner side
        else: a = np.arctan2(P[:, 2] - cz, P[:, 0] - cx)
        return a / (2 * np.pi) + 0.5, np.clip((P[:, 1] - y0) / (y1 - y0), 0, 1), RECT[ch], True
    _, c, e1, e2, a0, a1, b0, b1 = f
    a = ((P - c) @ e1 - a0) / max(a1 - a0, 1e-6); b = ((P - c) @ e2 - b0) / max(b1 - b0, 1e-6)
    return a, b, slots[ch], False


def charts(V, F, tri_ch, J):
    fr, slots = chart_frames(V, F, tri_ch, J)
    keymap = {}; src = []; uvs = []; nf = []
    for t, tri in enumerate(F):
        ch = tri_ch[t]; u, v, R, cyl = chart_uv(V[tri], ch, fr, slots); wrap = cyl and (u.max() - u.min() > 0.5); out = []
        x0, y0, w, h = R
        for k in range(3):
            uu = u[k] + (1.0 if wrap and u[k] < 0.5 else 0.0); key = (int(tri[k]), ch, uu > 1.0)
            if key not in keymap:
                keymap[key] = len(src); src.append(int(tri[k]))
                uvs.append((x0 + (0.04 + 0.9 * uu) * w, y0 + (0.03 + 0.94 * v[k]) * h) if cyl else (x0 + (0.05 + 0.9 * uu) * w, y0 + (0.05 + 0.9 * v[k]) * h))
            out.append(keymap[key])
        nf.append(out)
    return np.array(src), np.array(uvs, np.float32), np.array(nf, np.int64)


def paint(sc, V, F, UV, N, painter):
    """gather every texel's rest-pose point, then paint them in one vectorised pass"""
    rows, cols, pts, nrm = [], [], [], []
    P2 = UV[F] * TS; P3 = V[F]; N3 = N[F]
    for t in range(len(F)):
        uv = P2[t]; x0, y0 = np.floor(uv.min(0)).astype(int) - 1; x1, y1 = np.ceil(uv.max(0)).astype(int) + 1
        x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, TS - 1), min(y1, TS - 1)
        if x1 < x0 or y1 < y0: continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5); q = np.stack([X.ravel(), Y.ravel()], 1)
        a, b, c = uv; v0, v1 = b - a, c - a; d = v0[0] * v1[1] - v1[0] * v0[1]
        if abs(d) < 1e-9: continue
        w1 = ((q[:, 0] - a[0]) * v1[1] - v1[0] * (q[:, 1] - a[1])) / d; w2 = (v0[0] * (q[:, 1] - a[1]) - (q[:, 0] - a[0]) * v0[1]) / d; w0 = 1 - w1 - w2
        m = (w0 > -0.05) & (w1 > -0.05) & (w2 > -0.05)
        if not m.any(): continue
        W = np.stack([w0[m], w1[m], w2[m]], 1)
        pts.append(W @ P3[t]); nrm.append(W @ N3[t]); px = q[m].astype(int); rows.append(TS - 1 - px[:, 1]); cols.append(px[:, 0])
    P = np.concatenate(pts).astype(np.float32); Nn = np.concatenate(nrm); R_ = np.concatenate(rows); C_ = np.concatenate(cols)
    Nn /= np.maximum(np.linalg.norm(Nn, axis=1, keepdims=True), 1e-9)
    idx, dsub = sc.owner(P, 'rest')
    G = np.array([op[3] if op[3] is not None else 0 for op in sc.ops], np.int32)[idx]
    R, G = painter(sc, P, Nn, G, dsub)
    B = np.array([GLOSS.get(int(g), 0.2) for g in range(16)], np.float32)[G]
    tex = np.zeros((TS, TS, 4), np.uint8)
    tex[R_, C_, 0] = np.clip(R * 255, 0, 255); tex[R_, C_, 1] = G * 16 + 8; tex[R_, C_, 2] = np.clip(B * 255, 0, 255); tex[R_, C_, 3] = 255
    return dilate(tex, 8)


def noise3(P, f, seed=0.0):
    q = P * f + seed
    return np.sin(q[:, 0] * 1.7 + np.sin(q[:, 1] * 2.3)) * np.sin(q[:, 1] * 1.9 + np.sin(q[:, 2] * 2.1)) * np.sin(q[:, 2] * 2.2 + np.sin(q[:, 0] * 1.3))


def default_painter(sc, P, N, G, dsub):
    """skin pores and warts, cloth weave, leather grain, worn metal, dark hollows, painted eyes"""
    R = np.full(len(P), 0.5, np.float32); G = G.copy()
    skin = G == 0; k = sc.skin
    R[skin] += k * (0.05 * noise3(P[skin], 160) + 0.03 * noise3(P[skin], 420, 3)) + sc.wart * np.clip(noise3(P[skin], 70, 9) - 0.55, 0, 1) * -0.9
    cl = (G >= 2) & (G <= 6)
    R[cl] += 0.045 * np.sin(P[cl, 1] * 2600) * np.sin((P[cl, 0] + P[cl, 2]) * 2600) + 0.06 * noise3(P[cl], 50, 7) - 0.12 * np.clip(noise3(P[cl], 18, 2) - 0.4, 0, 1)
    le = (G == 8) | (G == 7)
    R[le] += 0.07 * noise3(P[le], 90, 1) + 0.04 * noise3(P[le], 300, 2)
    me = (G == 9) | (G == 10)
    R[me] += 0.05 * noise3(P[me], 60, 4) - 0.1 * (noise3(P[me], 30, 5) > 0.6)
    hr = (G == 1)
    R[hr] += 0.12 * np.sin(np.arctan2(P[hr, 0], P[hr, 2]) * 170 + P[hr, 1] * 60 + 3 * noise3(P[hr], 40)) + 0.05 * noise3(P[hr], 300)
    # hollows cut out of the sculpt (eye sockets, nostrils, mouths) read dark
    hol = np.abs(dsub) < 0.0035
    R[hol] = np.minimum(R[hol], 0.16 + np.abs(dsub[hol]) * 60)
    for c, r, kind in sc.eyes:
        d = P - (c + np.array([0, 0, r], np.float32)); near = np.linalg.norm(P - c, axis=1) < r * 1.15
        if kind == 'round':
            ir = near & (np.hypot(d[:, 0], d[:, 1]) < r * 0.62) & (d[:, 2] > -r * 0.5); G[ir] = REG['iris']
            pu = near & (np.hypot(d[:, 0], d[:, 1]) < r * 0.28) & (d[:, 2] > -r * 0.3); R[pu] = 0.04
        elif kind == 'slit':
            pu = near & (np.abs(d[:, 0]) < r * 0.16) & (np.abs(d[:, 1]) < r * 0.7) & (d[:, 2] > -r * 0.4); R[pu] = 0.03
        R[near & ~(np.abs(d[:, 0]) < r * 0.16)] += 0.12
    return R, G


# ======================= the kinds =======================
def goblin():
    J = joints(hipsY=0.74, spineY=0.83, chestY=1.02, neckY=1.27, headTop=1.64, headZ=0.04, sh=0.17, shoulderY=1.2, elbowY=0.94, wristY=0.68, handTip=0.55, thx=0.1, thighY=0.71, kneeY=0.39, ankleY=0.07)
    sc = Sculpt(J); sh, thx = J['sh'], J['thx']
    sc.add('core', 0, 0, lambda P: E(P, (0, 0.76, -0.01), (0.13, 0.09, 0.1)))
    sc.add('core', 0.05, 0, lambda P: S(P, (0, 0.9, 0.035), 0.115))
    sc.add('core', 0.06, 0, lambda P: E(P, (0, 1.06, -0.02), (0.125, 0.12, 0.09)))
    sc.add('core', 0.05, 0, lambda P: S(P, (0, 1.12, -0.075), 0.085))
    sc.add('core', 0.05, 0, lambda P: RC(P, (-0.13, 1.16, -0.03), (0.13, 1.16, -0.03), 0.05, 0.05))
    sc.add('core', 0.006, REG['leather'], lambda P: RC(P, (0.125, 1.17, 0.02), (-0.1, 0.86, 0.11), 0.013, 0.013))
    sc.add('core', 0.008, REG['legs'], lambda P: E(P, (0, 0.73, 0.0), (0.142, 0.075, 0.115)))
    sc.add('core', 0.01, REG['legs'], lambda P: RB(P, (0, 0.6, 0.075), (0.07, 0.085, 0.012), 0.01))
    sc.add('core', 0.01, REG['legs'], lambda P: RB(P, (0, 0.62, -0.085), (0.08, 0.075, 0.012), 0.01))
    sc.add('core', 0.03, 0, lambda P: RC(P, (0, 1.12, -0.02), (0, 1.32, 0.04), 0.045, 0.04))
    sc.add('core', 0.03, 0, lambda P: E(P, (0, 1.44, 0.0), (0.12, 0.13, 0.13)))
    sc.add('core', 0.035, 0, lambda P: E(P, (0, 1.37, 0.06), (0.095, 0.07, 0.085)))
    sc.add('core', 0.02, 0, lambda P: S(P, (0, 1.315, 0.1), 0.03))
    sc.add('core', 0.012, 0, lambda P: RC(P, (0, 1.44, 0.12), (0, 1.375, 0.205), 0.021, 0.012))
    sc.add('core', 0.01, 0, lambda P: S(P, (0, 1.37, 0.198), 0.015))
    sc.add('core', 0.015, 0, lambda P: RC(P, (-0.065, 1.465, 0.105), (0.065, 1.465, 0.105), 0.018, 0.018))
    for s in (1, -1):
        sc.sub('core', 0.008, lambda P, s=s: S(P, (s * 0.046, 1.44, 0.128), 0.022))
        sc.eye((s * 0.046, 1.44, 0.109), 0.019, 'slit')
        sc.add('core', 0.01, 0, lambda P, s=s: RC(P, (s * 0.1, 1.45, 0.0), (s * 0.27, 1.52, -0.05), 0.032, 0.005), pin='head')
        sc.add('core', 0.01, 0, lambda P, s=s: S(P, (s * 0.06, 1.38, 0.1), 0.026))
    sc.add('core', 0.006, REG['lips'], lambda P: E(P, (0, 1.352, 0.128), (0.055, 0.009, 0.022)))
    def lim(s, ca, cl):
        X = lambda v: s * v
        sc.add(ca, 0.03, 0, lambda P: S(P, (X(sh), 1.17, -0.02), 0.045))
        sc.add(ca, 0.02, 0, lambda P: RC(P, (X(sh + 0.015), 1.19, -0.01), (X(sh + 0.02), 0.94, 0.0), 0.035, 0.027))
        sc.add(ca, 0.015, 0, lambda P: RC(P, (X(sh + 0.02), 0.94, 0.0), (X(sh + 0.025), 0.69, 0.02), 0.028, 0.021))
        sc.add(ca, 0.006, REG['leather'], lambda P: RC(P, (X(sh + 0.025), 0.75, 0.016), (X(sh + 0.025), 0.69, 0.02), 0.027, 0.025))
        sc.add(ca, 0.012, 0, lambda P: RB(P, (X(sh + 0.03), 0.625, 0.026), (0.013, 0.045, 0.03), 0.01))
        for f in (-1, 0, 1): sc.add(ca, 0.006, 0, lambda P, f=f: RC(P, (X(sh + 0.03), 0.59, 0.026 + f * 0.018), (X(sh + 0.034), 0.53, 0.035 + f * 0.02), 0.008, 0.003))
        sc.add(cl, 0.04, 0, lambda P: RC(P, (X(thx), 0.73, 0), (X(thx + 0.01), 0.4, 0.03), 0.06, 0.04))
        sc.add(cl, 0.02, 0, lambda P: S(P, (X(thx + 0.01), 0.39, 0.045), 0.04))
        sc.add(cl, 0.02, 0, lambda P: RC(P, (X(thx + 0.01), 0.39, 0.03), (X(thx), 0.08, -0.01), 0.035, 0.025))
        sc.add(cl, 0.02, 0, lambda P: RB(P, (X(thx), 0.035, 0.07), (0.042, 0.028, 0.115), 0.02))
        for f in (-1, 0, 1): sc.add(cl, 0.01, 0, lambda P, f=f: RC(P, (X(thx + f * 0.022), 0.03, 0.15), (X(thx + f * 0.028), 0.018, 0.2), 0.013, 0.007))
    sc.limb(lim)
    sc.skin = 1.3; sc.wart = 0.35
    return 'goblin', sc, 0.68, 3000


def skeleton():
    J = joints(hipsY=0.95, spineY=1.05, chestY=1.3, neckY=1.6, headTop=1.86, sh=0.2, shoulderY=1.52, elbowY=1.23, wristY=0.97, handTip=0.86, thx=0.1, thighY=0.91, kneeY=0.48, ankleY=0.07)
    sc = Sculpt(J); sh, thx = J['sh'], J['thx']; B = 0
    # skull
    sc.add('core', 0, B, lambda P: E(P, (0, 1.765, -0.01), (0.082, 0.097, 0.102)))
    sc.add('core', 0.02, B, lambda P: E(P, (0, 1.71, 0.035), (0.06, 0.064, 0.064)))
    for s in (1, -1):
        sc.sub('core', 0.006, lambda P, s=s: S(P, (s * 0.031, 1.738, 0.086), 0.021))
        sc.add('core', 0.008, B, lambda P, s=s: RC(P, (s * 0.032, 1.712, 0.07), (s * 0.068, 1.72, 0.015), 0.011, 0.009))
        sc.add('core', 0.006, B, lambda P, s=s: RC(P, (s * 0.046, 1.69, 0.0), (s * 0.03, 1.633, 0.06), 0.011, 0.011))
    sc.sub('core', 0.004, lambda P: E(P, (0, 1.703, 0.092), (0.011, 0.017, 0.02)))
    sc.add('core', 0.006, B, lambda P: RC(P, (-0.03, 1.632, 0.064), (0.03, 1.632, 0.064), 0.012, 0.012))
    sc.add('core', 0.004, REG['eyewhite'], lambda P: RB(P, (0, 1.676, 0.075), (0.026, 0.009, 0.008), 0.003))
    # spine, neck, ribs, sternum, collarbones, shoulder blades, pelvis
    for i in range(18):
        y0 = 0.98 + i * 0.0395; z0 = -0.04 + 0.02 * math.sin(i / 15 * 3.0) + (0.025 if i > 15 else 0)
        sc.add('core', 0.006, B, lambda P, y0=y0, z0=z0: S(P, (0, y0, z0), 0.023))
    sc.add('core', 0.006, B, lambda P: RC(P, (0, 1.0, -0.04), (0, 1.7, -0.01), 0.016, 0.015))
    for i in range(8):
        y = 1.47 - i * 0.042; rx = 0.1 + 0.035 * math.sin((i + 1) / 9 * math.pi); rz = 0.078
        for s in (1, -1):
            pts = []
            for k in range(7):
                a = k / 6 * math.pi * 0.92
                pts.append((s * math.sin(a) * rx, y - 0.05 * (k / 6) ** 1.5, -math.cos(a) * rz + 0.005))
            for k in range(6):
                sc.add('core', 0.004, B, lambda P, a=pts[k], b=pts[k + 1]: RC(P, a, b, 0.011, 0.011))
    sc.add('core', 0.006, B, lambda P: RB(P, (0, 1.36, 0.083), (0.018, 0.09, 0.01), 0.007))
    for s in (1, -1):
        sc.add('core', 0.006, B, lambda P, s=s: RC(P, (s * 0.02, 1.5, 0.055), (s * 0.19, 1.53, 0.0), 0.014, 0.014))
        sc.add('core', 0.006, B, lambda P, s=s: E(P, (s * 0.09, 1.43, -0.07), (0.05, 0.07, 0.012)))
        sc.add('core', 0.01, B, lambda P, s=s: E(P, (s * 0.075, 0.97, -0.01), (0.058, 0.065, 0.025)))
    sc.add('core', 0.008, B, lambda P: RC(P, (-0.05, 0.88, 0.045), (0.05, 0.88, 0.045), 0.016, 0.016))
    sc.add('core', 0.01, B, lambda P: E(P, (0, 0.93, -0.06), (0.035, 0.05, 0.02)))
    def lim(s, ca, cl):
        X = lambda v: s * v
        sc.add(ca, 0.005, B, lambda P: S(P, (X(sh + 0.005), 1.5, -0.01), 0.03))
        sc.add(ca, 0.005, B, lambda P: RC(P, (X(sh + 0.01), 1.5, -0.01), (X(sh + 0.015), 1.25, -0.01), 0.02, 0.018))
        sc.add(ca, 0.005, B, lambda P: S(P, (X(sh + 0.015), 1.235, -0.01), 0.026))
        for o in (-0.011, 0.011): sc.add(ca, 0.004, B, lambda P, o=o: RC(P, (X(sh + 0.016), 1.22, -0.01 + o), (X(sh + 0.02), 0.985, 0.005 + o * 0.6), 0.0125, 0.011))
        sc.add(ca, 0.005, B, lambda P: RB(P, (X(sh + 0.022), 0.94, 0.01), (0.009, 0.037, 0.03), 0.006))
        for f in (-1.5, -0.5, 0.5, 1.5): sc.add(ca, 0.003, B, lambda P, f=f: RC(P, (X(sh + 0.022), 0.905, 0.01 + f * 0.013), (X(sh + 0.026), 0.85, 0.016 + f * 0.014), 0.0072, 0.005))
        sc.add(cl, 0.006, B, lambda P: S(P, (X(thx + 0.01), 0.905, 0.0), 0.032))
        sc.add(cl, 0.005, B, lambda P: RC(P, (X(thx + 0.01), 0.9, 0.0), (X(thx), 0.5, 0.01), 0.024, 0.021))
        sc.add(cl, 0.005, B, lambda P: S(P, (X(thx), 0.485, 0.012), 0.033))
        sc.add(cl, 0.005, B, lambda P: S(P, (X(thx), 0.485, 0.04), 0.017))
        sc.add(cl, 0.005, B, lambda P: RC(P, (X(thx), 0.47, 0.005), (X(thx), 0.09, -0.01), 0.022, 0.018))
        sc.add(cl, 0.004, B, lambda P: RC(P, (X(thx + 0.024), 0.46, -0.005), (X(thx + 0.022), 0.1, -0.015), 0.011, 0.01))
        sc.add(cl, 0.006, B, lambda P: RB(P, (X(thx), 0.025, 0.045), (0.036, 0.02, 0.09), 0.014))
    sc.limb(lim)
    sc.skin = 1.6
    return 'skeleton', sc, 1.0, 3000


def dwarf():
    J = joints(hipsY=0.78, spineY=0.89, chestY=1.12, neckY=1.42, headTop=1.72, headZ=0.02, sh=0.25, shoulderY=1.34, elbowY=1.08, wristY=0.86, handTip=0.74, thx=0.12, thighY=0.74, kneeY=0.4, ankleY=0.07)
    sc = Sculpt(J); sh, thx = J['sh'], J['thx']
    T = REG['body']
    sc.add('core', 0, REG['legs'], lambda P: E(P, (0, 0.8, 0), (0.17, 0.1, 0.13)))
    sc.add('core', 0.06, T, lambda P: E(P, (0, 1.05, 0), (0.2, 0.25, 0.16)))
    sc.add('core', 0.06, T, lambda P: E(P, (0, 1.2, 0.01), (0.215, 0.14, 0.155)))
    sc.add('core', 0.06, T, lambda P: E(P, (0, 0.95, 0.06), (0.16, 0.12, 0.115)))
    sc.add('core', 0.05, T, lambda P: RC(P, (-0.21, 1.32, -0.01), (0.21, 1.32, -0.01), 0.075, 0.075))
    sc.add('core', 0.006, REG['leather'], lambda P: E(P, (0, 0.87, 0.0), (0.2, 0.03, 0.165)))
    sc.add('core', 0.004, REG['brass'], lambda P: RB(P, (0, 0.87, 0.162), (0.032, 0.026, 0.01), 0.004))
    sc.add('core', 0.03, 0, lambda P: RC(P, (0, 1.3, 0), (0, 1.46, 0.015), 0.07, 0.065))
    sc.add('core', 0.03, 0, lambda P: E(P, (0, 1.545, 0.005), (0.095, 0.105, 0.105)))
    sc.add('core', 0.03, 0, lambda P: E(P, (0, 1.48, 0.04), (0.077, 0.075, 0.075)))
    sc.add('core', 0.012, 0, lambda P: RC(P, (0, 1.535, 0.1), (0, 1.485, 0.135), 0.016, 0.024))
    sc.add('core', 0.01, 0, lambda P: S(P, (0, 1.478, 0.13), 0.026))
    sc.add('core', 0.015, REG['brow'], lambda P: RC(P, (-0.052, 1.556, 0.092), (0.052, 1.556, 0.092), 0.018, 0.018))
    for s in (1, -1):
        sc.sub('core', 0.008, lambda P, s=s: S(P, (s * 0.036, 1.532, 0.108), 0.018))
        sc.eye((s * 0.036, 1.532, 0.093), 0.014, 'round')
        sc.add('core', 0.008, 0, lambda P, s=s: E(P, (s * 0.098, 1.53, 0.0), (0.014, 0.03, 0.02)))
        sc.add('core', 0.01, REG['hair'], lambda P, s=s: RC(P, (s * 0.02, 1.49, 0.115), (s * 0.07, 1.47, 0.09), 0.012, 0.008))
    # the beard: a great spade of it, down over the belly
    sc.add('core', 0.03, REG['hair'], lambda P: E(P, (0, 1.4, 0.075), (0.105, 0.12, 0.07)), pin='head')
    sc.add('core', 0.03, REG['hair'], lambda P: RC(P, (0, 1.38, 0.1), (0, 1.1, 0.16), 0.075, 0.035), pin='head')
    sc.add('core', 0.02, REG['hair'], lambda P: E(P, (0, 1.6, -0.06), (0.1, 0.06, 0.07)))
    # a nasal helm
    sc.add('core', 0.006, REG['metal'], lambda P: C.smax(E(P, (0, 1.6, 0.0), (0.107, 0.095, 0.112)), 1.565 - P[:, 1], 0.006))
    sc.add('core', 0.004, REG['metal'], lambda P: RB(P, (0, 1.535, 0.117), (0.009, 0.035, 0.006), 0.004))
    sc.add('core', 0.004, REG['brass'], lambda P: C.smax(E(P, (0, 1.6, 0.0), (0.113, 0.1, 0.118)), np.abs(P[:, 1] - 1.578) - 0.012, 0.004))
    def lim(s, ca, cl):
        X = lambda v: s * v
        sc.add(ca, 0.03, REG['arms'], lambda P: S(P, (X(sh), 1.32, -0.01), 0.075))
        sc.add(ca, 0.03, REG['arms'], lambda P: RC(P, (X(sh + 0.02), 1.32, -0.01), (X(sh + 0.03), 1.07, 0.0), 0.062, 0.05))
        sc.add(ca, 0.02, REG['fore'], lambda P: RC(P, (X(sh + 0.03), 1.07, 0.0), (X(sh + 0.035), 0.86, 0.02), 0.05, 0.04))
        sc.add(ca, 0.008, REG['leather'], lambda P: RC(P, (X(sh + 0.035), 0.98, 0.012), (X(sh + 0.036), 0.865, 0.02), 0.047, 0.044))
        sc.add(ca, 0.015, 0, lambda P: RB(P, (X(sh + 0.04), 0.8, 0.022), (0.027, 0.05, 0.042), 0.02))
        sc.add(cl, 0.05, REG['legs'], lambda P: RC(P, (X(thx), 0.77, 0), (X(thx), 0.42, 0.02), 0.085, 0.06))
        sc.add(cl, 0.03, REG['legs2'], lambda P: RC(P, (X(thx), 0.41, 0.01), (X(thx), 0.1, 0.0), 0.056, 0.045))
        sc.add(cl, 0.01, REG['feet'], lambda P: RC(P, (X(thx), 0.27, 0.0), (X(thx), 0.06, 0.01), 0.06, 0.055))
        sc.add(cl, 0.02, REG['feet'], lambda P: RB(P, (X(thx), 0.04, 0.06), (0.052, 0.038, 0.115), 0.026))
    sc.limb(lim)
    sc.skin = 1.0
    return 'dwarf', sc, 0.8, 3000


def imp():
    J = joints(hipsY=0.78, spineY=0.88, chestY=1.08, neckY=1.32, headTop=1.7, headZ=0.03, sh=0.17, shoulderY=1.24, elbowY=0.99, wristY=0.74, handTip=0.61, thx=0.09, thighY=0.75, kneeY=0.42, ankleY=0.07)
    sc = Sculpt(J); sh, thx = J['sh'], J['thx']; H = REG['leather']; WG = REG['arms']
    sc.add('core', 0, 0, lambda P: E(P, (0, 0.79, 0), (0.11, 0.08, 0.09)))
    sc.add('core', 0.05, 0, lambda P: S(P, (0, 0.92, 0.03), 0.1))
    sc.add('core', 0.05, 0, lambda P: E(P, (0, 1.11, -0.01), (0.12, 0.11, 0.085)))
    sc.add('core', 0.04, 0, lambda P: RC(P, (-0.13, 1.21, -0.02), (0.13, 1.21, -0.02), 0.045, 0.045))
    sc.add('core', 0.03, 0, lambda P: RC(P, (0, 1.18, -0.01), (0, 1.37, 0.03), 0.035, 0.032))
    sc.add('core', 0.03, 0, lambda P: E(P, (0, 1.47, 0.01), (0.1, 0.11, 0.11)))
    sc.add('core', 0.035, 0, lambda P: E(P, (0, 1.41, 0.05), (0.075, 0.07, 0.072)))
    sc.add('core', 0.015, 0, lambda P: RC(P, (0, 1.38, 0.08), (0, 1.31, 0.11), 0.03, 0.009))
    sc.add('core', 0.01, 0, lambda P: RC(P, (0, 1.46, 0.105), (0, 1.425, 0.135), 0.012, 0.014))
    sc.add('core', 0.012, 0, lambda P: RC(P, (-0.055, 1.49, 0.095), (0.055, 1.49, 0.095), 0.016, 0.016))
    sc.add('core', 0.006, REG['lips'], lambda P: E(P, (0, 1.384, 0.115), (0.05, 0.007, 0.018)))
    for s in (1, -1):
        sc.sub('core', 0.007, lambda P, s=s: S(P, (s * 0.038, 1.47, 0.112), 0.019))
        sc.eye((s * 0.038, 1.47, 0.096), 0.016, 'slit')
        sc.add('core', 0.008, 0, lambda P, s=s: RC(P, (s * 0.09, 1.47, 0.0), (s * 0.2, 1.53, -0.04), 0.024, 0.004), pin='head')
        sc.add('core', 0.006, H, lambda P, s=s: RC(P, (s * 0.05, 1.555, 0.04), (s * 0.085, 1.64, 0.0), 0.022, 0.012), pin='head', grp='horn' + ('L' if s > 0 else 'R'))
        sc.add('core', 0.004, H, lambda P, s=s: RC(P, (s * 0.085, 1.64, 0.0), (s * 0.08, 1.7, -0.06), 0.012, 0.003), pin='head', grp='horn' + ('L' if s > 0 else 'R'))
        wing(sc, s, (0.07, 1.18, -0.08), (0.2, 1.34, -0.15), [(0.3, 1.5, -0.2), (0.4, 1.28, -0.2), (0.33, 1.06, -0.17), (0.18, 0.98, -0.13)], 0.005, 0.011, WG, H, 'wing' + ('L' if s > 0 else 'R'))
    sc.add('core', 0.02, 0, lambda P: RC(P, (0, 0.77, -0.07), (0, 0.5, -0.3), 0.02, 0.012), pin='hips', grp='tail')
    sc.add('core', 0.01, 0, lambda P: RC(P, (0, 0.5, -0.3), (0, 0.42, -0.44), 0.012, 0.006), pin='hips', grp='tail')
    sc.add('core', 0.006, H, lambda P: E(P, (0, 0.415, -0.465), (0.03, 0.02, 0.035)), pin='hips', grp='tail')
    def lim(s, ca, cl):
        X = lambda v: s * v
        sc.add(ca, 0.025, 0, lambda P: S(P, (X(sh), 1.21, -0.02), 0.04))
        sc.add(ca, 0.02, 0, lambda P: RC(P, (X(sh + 0.012), 1.23, -0.01), (X(sh + 0.018), 0.99, 0.0), 0.028, 0.022))
        sc.add(ca, 0.015, 0, lambda P: RC(P, (X(sh + 0.018), 0.99, 0.0), (X(sh + 0.022), 0.75, 0.02), 0.022, 0.017))
        sc.add(ca, 0.01, 0, lambda P: RB(P, (X(sh + 0.025), 0.69, 0.024), (0.011, 0.04, 0.025), 0.008))
        for f in (-1, 0, 1): sc.add(ca, 0.005, H, lambda P, f=f: RC(P, (X(sh + 0.026), 0.655, 0.024 + f * 0.016), (X(sh + 0.03), 0.59, 0.03 + f * 0.02), 0.007, 0.0025))
        sc.add(cl, 0.03, 0, lambda P: RC(P, (X(thx), 0.76, 0.0), (X(thx), 0.45, 0.05), 0.045, 0.03))
        sc.add(cl, 0.02, 0, lambda P: RC(P, (X(thx), 0.44, 0.05), (X(thx), 0.18, -0.05), 0.028, 0.02))
        sc.add(cl, 0.015, 0, lambda P: RC(P, (X(thx), 0.18, -0.05), (X(thx), 0.05, 0.02), 0.02, 0.022))
        sc.add(cl, 0.008, REG['feet'], lambda P: RB(P, (X(thx), 0.03, 0.03), (0.025, 0.028, 0.04), 0.012))
    sc.limb(lim)
    sc.skin = 1.2; sc.wart = 0.15
    return 'imp', sc, 0.58, 3000


def demon():
    J = joints(hipsY=0.98, spineY=1.1, chestY=1.36, neckY=1.64, headTop=1.94, headZ=0.03, sh=0.27, shoulderY=1.58, elbowY=1.26, wristY=0.96, handTip=0.82, thx=0.13, thighY=0.94, kneeY=0.52, ankleY=0.1)
    sc = Sculpt(J); sh, thx = J['sh'], J['thx']; H = REG['leather']; WG = REG['arms']
    sc.add('core', 0, REG['legs'], lambda P: E(P, (0, 0.95, 0), (0.19, 0.1, 0.14)))
    sc.add('core', 0.06, 0, lambda P: E(P, (0, 1.18, 0.03), (0.15, 0.16, 0.11)))
    sc.add('core', 0.07, 0, lambda P: E(P, (0, 1.43, 0), (0.22, 0.18, 0.15)))
    for s in (1, -1):
        sc.add('core', 0.04, 0, lambda P, s=s: E(P, (s * 0.09, 1.47, 0.09), (0.1, 0.07, 0.06)))
        sc.add('core', 0.05, 0, lambda P, s=s: RC(P, (0, 1.67, -0.03), (s * 0.2, 1.58, -0.02), 0.075, 0.065))
    sc.add('core', 0.03, 0, lambda P: RC(P, (0, 1.55, -0.01), (0, 1.73, 0.02), 0.08, 0.07))
    sc.add('core', 0.03, 0, lambda P: E(P, (0, 1.82, 0.0), (0.095, 0.1, 0.11)))
    sc.add('core', 0.03, 0, lambda P: E(P, (0, 1.75, 0.055), (0.086, 0.066, 0.086)))
    sc.add('core', 0.015, 0, lambda P: RC(P, (-0.06, 1.835, 0.095), (0.06, 1.835, 0.095), 0.026, 0.026))
    sc.add('core', 0.01, 0, lambda P: RC(P, (0, 1.8, 0.11), (0, 1.755, 0.14), 0.02, 0.026))
    sc.add('core', 0.006, REG['lips'], lambda P: E(P, (0, 1.725, 0.125), (0.05, 0.009, 0.02)))
    for s in (1, -1):
        sc.sub('core', 0.008, lambda P, s=s: S(P, (s * 0.04, 1.81, 0.112), 0.02))
        sc.eye((s * 0.04, 1.81, 0.097), 0.016, 'slit')
        sc.add('core', 0.004, REG['brass'], lambda P, s=s: RC(P, (s * 0.03, 1.73, 0.12), (s * 0.034, 1.7, 0.125), 0.008, 0.002))
        sc.add('core', 0.008, 0, lambda P, s=s: RC(P, (s * 0.09, 1.82, 0.0), (s * 0.17, 1.86, -0.04), 0.022, 0.004), pin='head')
        pts = [(s * 0.065, 1.89, 0.01), (s * 0.16, 1.97, -0.05), (s * 0.24, 1.91, -0.12), (s * 0.255, 1.8, -0.07), (s * 0.22, 1.76, 0.02)]
        rad = [0.042, 0.034, 0.026, 0.018, 0.011, 0.005]
        for k in range(4): sc.add('core', 0.01, H, lambda P, a=pts[k], b=pts[k + 1], r0=rad[k], r1=rad[k + 1]: RC(P, a, b, r0, r1), pin='head', grp='horn' + ('L' if s > 0 else 'R'))
        wing(sc, s, (0.12, 1.5, -0.1), (0.42, 1.86, -0.26), [(0.6, 2.1, -0.36), (0.86, 1.82, -0.38), (0.84, 1.42, -0.34), (0.6, 1.1, -0.26)], 0.008, 0.026, WG, H, 'wing' + ('L' if s > 0 else 'R'))
    sc.add('core', 0.03, 0, lambda P: RC(P, (0, 0.95, -0.12), (0, 0.6, -0.45), 0.05, 0.03), pin='hips', grp='tail')
    sc.add('core', 0.02, 0, lambda P: RC(P, (0, 0.6, -0.45), (0, 0.3, -0.72), 0.03, 0.015), pin='hips', grp='tail')
    sc.add('core', 0.008, H, lambda P: E(P, (0, 0.28, -0.75), (0.05, 0.03, 0.06)), pin='hips', grp='tail')
    sc.add('core', 0.01, REG['legs'], lambda P: RB(P, (0, 0.8, 0.13), (0.1, 0.12, 0.015), 0.012))
    def lim(s, ca, cl):
        X = lambda v: s * v
        sc.add(ca, 0.04, 0, lambda P: S(P, (X(sh), 1.55, 0), 0.095))
        sc.add(ca, 0.04, 0, lambda P: RC(P, (X(sh + 0.03), 1.56, -0.01), (X(sh + 0.04), 1.26, 0.0), 0.085, 0.07))
        sc.add(ca, 0.03, 0, lambda P: E(P, (X(sh + 0.04), 1.4, 0.03), (0.07, 0.1, 0.07)))
        sc.add(ca, 0.03, 0, lambda P: RC(P, (X(sh + 0.04), 1.26, 0.0), (X(sh + 0.05), 0.97, 0.02), 0.07, 0.055))
        sc.add(ca, 0.03, 0, lambda P: E(P, (X(sh + 0.045), 1.17, 0.01), (0.072, 0.09, 0.068)))
        sc.add(ca, 0.02, 0, lambda P: RB(P, (X(sh + 0.06), 0.9, 0.025), (0.03, 0.06, 0.05), 0.025))
        for f in (-1, 0, 1): sc.add(ca, 0.008, H, lambda P, f=f: RC(P, (X(sh + 0.062), 0.85, 0.025 + f * 0.028), (X(sh + 0.068), 0.79, 0.035 + f * 0.03), 0.013, 0.004))
        sc.add(cl, 0.05, 0, lambda P: RC(P, (X(thx), 0.95, 0), (X(thx), 0.55, 0.06), 0.11, 0.08))
        sc.add(cl, 0.04, 0, lambda P: E(P, (X(thx), 0.76, 0.05), (0.09, 0.16, 0.085)))
        sc.add(cl, 0.03, REG['legs2'], lambda P: RC(P, (X(thx), 0.53, 0.06), (X(thx), 0.24, -0.08), 0.072, 0.05))
        sc.add(cl, 0.02, REG['legs2'], lambda P: RC(P, (X(thx), 0.24, -0.08), (X(thx), 0.07, 0.02), 0.048, 0.042))
        sc.add(cl, 0.012, REG['feet'], lambda P: RB(P, (X(thx), 0.045, 0.035), (0.052, 0.045, 0.065), 0.02))
    sc.limb(lim)
    sc.skin = 1.3; sc.wart = 0.2
    return 'demon', sc, 1.45, 6000


def ogre():
    J = joints(hipsY=0.82, spineY=0.95, chestY=1.22, neckY=1.5, headTop=1.76, headZ=0.08, sh=0.28, shoulderY=1.46, elbowY=1.12, wristY=0.8, handTip=0.65, thx=0.15, thighY=0.78, kneeY=0.42, ankleY=0.07)
    sc = Sculpt(J); sh, thx = J['sh'], J['thx']
    sc.add('core', 0, 0, lambda P: E(P, (0, 1.0, 0.06), (0.24, 0.24, 0.21)))
    sc.add('core', 0.07, 0, lambda P: E(P, (0, 1.3, -0.01), (0.24, 0.16, 0.17)))
    sc.add('core', 0.06, 0, lambda P: S(P, (0, 1.42, -0.09), 0.14))
    sc.add('core', 0.06, 0, lambda P: E(P, (0, 0.85, 0), (0.21, 0.11, 0.15)))
    sc.add('core', 0.008, REG['legs'], lambda P: E(P, (0, 0.82, 0.0), (0.228, 0.1, 0.168)))
    sc.add('core', 0.01, REG['legs'], lambda P: RB(P, (0, 0.66, 0.15), (0.1, 0.12, 0.015), 0.012))
    sc.add('core', 0.01, REG['legs'], lambda P: RB(P, (0, 0.67, -0.15), (0.12, 0.11, 0.015), 0.012))
    sc.add('core', 0.006, REG['leather'], lambda P: E(P, (0, 0.91, 0.01), (0.238, 0.022, 0.205)))
    sc.add('core', 0.04, 0, lambda P: RC(P, (0, 1.38, 0.0), (0, 1.56, 0.07), 0.09, 0.085))
    sc.add('core', 0.03, 0, lambda P: E(P, (0, 1.63, 0.06), (0.09, 0.09, 0.1)))
    sc.add('core', 0.03, 0, lambda P: E(P, (0, 1.565, 0.12), (0.095, 0.07, 0.08)))
    sc.add('core', 0.02, 0, lambda P: S(P, (0, 1.525, 0.165), 0.04))
    sc.add('core', 0.015, 0, lambda P: RC(P, (0, 1.645, 0.15), (0, 1.6, 0.19), 0.02, 0.03))
    sc.add('core', 0.015, 0, lambda P: RC(P, (-0.06, 1.665, 0.135), (0.06, 1.665, 0.135), 0.022, 0.022))
    sc.add('core', 0.006, REG['lips'], lambda P: E(P, (0, 1.545, 0.185), (0.055, 0.01, 0.02)))
    for s in (1, -1):
        sc.sub('core', 0.006, lambda P, s=s: S(P, (s * 0.035, 1.645, 0.148), 0.014))
        sc.eye((s * 0.035, 1.645, 0.137), 0.011, 'round', 0.003)
        sc.add('core', 0.004, REG['brass'], lambda P, s=s: RC(P, (s * 0.04, 1.535, 0.178), (s * 0.05, 1.6, 0.19), 0.012, 0.004), pin='head')
        sc.add('core', 0.008, 0, lambda P, s=s: E(P, (s * 0.09, 1.63, 0.05), (0.016, 0.03, 0.022)))
        sc.add('core', 0.05, 0, lambda P, s=s: S(P, (s * 0.27, 1.43, -0.01), 0.1))
    def lim(s, ca, cl):
        X = lambda v: s * v
        sc.add(ca, 0.04, 0, lambda P: RC(P, (X(sh + 0.03), 1.44, -0.01), (X(sh + 0.05), 1.12, 0.01), 0.1, 0.085))
        sc.add(ca, 0.03, 0, lambda P: RC(P, (X(sh + 0.05), 1.12, 0.01), (X(sh + 0.06), 0.82, 0.03), 0.085, 0.07))
        sc.add(ca, 0.03, 0, lambda P: E(P, (X(sh + 0.055), 1.02, 0.02), (0.085, 0.1, 0.08)))
        sc.add(ca, 0.02, 0, lambda P: RB(P, (X(sh + 0.07), 0.74, 0.03), (0.045, 0.07, 0.06), 0.035))
        sc.add(cl, 0.05, 0, lambda P: RC(P, (X(thx), 0.8, 0), (X(thx), 0.44, 0.03), 0.12, 0.09))
        sc.add(cl, 0.03, 0, lambda P: RC(P, (X(thx), 0.42, 0.02), (X(thx), 0.09, 0.0), 0.085, 0.07))
        sc.add(cl, 0.025, 0, lambda P: RB(P, (X(thx), 0.045, 0.07), (0.072, 0.045, 0.13), 0.03))
    sc.limb(lim)
    sc.skin = 1.4; sc.wart = 0.45
    return 'ogre', sc, 1.5, 5000


KINDS = {'goblin': goblin, 'skeleton': skeleton, 'dwarf': dwarf, 'imp': imp, 'demon': demon, 'ogre': ogre}


def build(name):
    kind, sc, scale, tris = KINDS[name]()
    J = sc.J
    bpy.ops.wm.read_factory_settings(use_empty=True)
    span = max(0.9, J['sh'] + 0.7)
    wings = name in ('demon', 'imp')
    lo = (-span - (0.45 if name == 'demon' else 0.1), -0.04, -0.86 if name == 'demon' else (-0.55 if name == 'imp' else -0.25))
    hi = (span + (0.45 if name == 'demon' else 0.1), J['headTop'] + (0.25 if name == 'demon' else 0.08), 0.28)
    step = 0.0032 if name == 'skeleton' else (0.0055 if name in ('demon', 'ogre') else 0.004)
    v, f, ne = grid_fast(lambda P: sc.sdf(P, 'A'), lo, hi, step)
    log(name, 'marched', len(v), len(f), 'evals', ne)
    ob = to_blender(name, v, f); decimate(ob, tris)
    for _ in range(3):
        n = len(ob.data.polygons)
        if n <= tris * 1.02: break
        decimate(ob, int(tris * 0.99))
    VA, F = mesh_arrays(ob)
    W, nbad = weights(ob, J)
    # parts pinned to one bone (wings to the chest, tails to the hips, horns to the head)
    idx, _ = sc.owner(VA, 'A')
    for i, op in enumerate(sc.ops):
        if op[0] == 'add' and op[5]:
            m = idx == i
            if m.any(): W[m] = 0; W[m, BI[op[5]]] = 1
    V0 = lbs_rest(VA, W, J)
    vch = np.array([CHART_OF[BONES[i]] for i in W.argmax(1)], dtype=object)
    for i, g in sc.grp.items(): vch[idx == i] = g
    tri_ch = []
    for tri in F:
        c = list(vch[tri]); tri_ch.append(max(set(c), key=c.count))
    src, UV, F2 = charts(V0, F, tri_ch, J)
    N0 = vertex_normals(V0, F)
    AO = vertex_ao(V0, F, N0, rays=32, dist=0.2)
    idx4, wt4, _ = top4(W)
    tex = paint(sc, V0[src], F2, UV, N0[src], default_painter)
    save_atomic(OUT + f'foe_{name}.png', img=cv2.cvtColor(tex, cv2.COLOR_RGBA2BGRA))
    log(name, len(src), 'verts', len(F2), 'tris, strays', nbad)
    return dict(pos=V0[src], uv=UV, ao=AO[src], index=F2, src=src, si=idx4[src], sw=wt4[src]), bone_table(J), dict(scale=scale, height=J['headTop'], hipsY=J['hipsY'])


if __name__ == '__main__':
    names = sys.argv[1].split(',') if len(sys.argv) > 1 else list(KINDS)
    cache = '/home/claude/assets/cache/'
    for n in names:
        m, bones, info = build(n)
        np.savez(cache + f'foe_{n}.npz', **m, bones=json.dumps(bones), info=json.dumps(info))
    # pack every built kind
    blob = bytearray(); toc = {}; bt = {}; inf = {}
    def put(arr, dt):
        global blob
        a = np.ascontiguousarray(arr, dtype=dt).ravel(); off = len(blob); blob += a.tobytes()
        while len(blob) % 4: blob += b'\0'
        return [off, a.size, np.dtype(dt).name]
    for n in KINDS:
        pth = cache + f'foe_{n}.npz'
        if not os.path.exists(pth): continue
        z = np.load(pth)
        toc[n] = {'count': len(z['pos']), 'pos': put(z['pos'], np.float32), 'uv': put(z['uv'], np.float32), 'ao': put(np.clip(z['ao'] * 255, 0, 255), np.uint8),
                  'index': put(z['index'], np.uint16), 'src': put(z['src'], np.uint16), 'si': put(z['si'], np.uint8), 'sw': put(np.round(z['sw'] * 255), np.uint8)}
        bt[n] = json.loads(str(z['bones'])); inf[n] = json.loads(str(z['info']))
    save_atomic(OUT + 'foes.bin', bytes(blob)); save_atomic(OUT + 'foes.json', js={'meshes': toc, 'bones': bt, 'info': inf, 'regions': REG})
    log('wrote foes', list(toc), len(blob))
