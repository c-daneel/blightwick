"""Builds Blightwick's character assets with Blender (bpy) + numpy.
  stage 'mesh'  : sculpt -> marching cubes -> Blender decimate + automatic bone weights (A-pose) -> cache
  stage 'all'   : + shape variants, rest pose, UV charts, AO, hair/beards, texture -> blightwick/chars/
"""
import sys, os, json, math, time
import numpy as np
from skimage.measure import marching_cubes
import bpy, bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree
sys.path.insert(0, os.path.dirname(__file__))
import charsdf as C

OUT = '/home/claude/blightwick/chars/'
CACHE = '/home/claude/assets/cache/'
os.makedirs(OUT, exist_ok=True); os.makedirs(CACHE, exist_ok=True)
BONES = ['root', 'hips', 'spine', 'chest', 'head', 'lUA', 'lFA', 'lHand', 'rUA', 'rFA', 'rHand', 'lTh', 'lSh', 'rTh', 'rSh']
BI = {b: i for i, b in enumerate(BONES)}
T0 = time.time()
def log(*a): print(f'[{time.time() - T0:6.1f}s]', *a, flush=True)


def save_atomic(path, data=None, img=None, js=None):
    """write under a temporary name, then swap in, so the dev server never serves half a file"""
    tmp = path[:-4] + '.tmp' + path[-4:]
    if img is not None:
        import cv2; cv2.imwrite(tmp, img)
    elif js is not None: json.dump(js, open(tmp, 'w'))
    else: open(tmp, 'wb').write(data)
    os.replace(tmp, path)


def grid_mesh(sdf, lo, hi, step, slab=24):
    lo = np.array(lo, np.float32); hi = np.array(hi, np.float32)
    nx, ny, nz = [int(math.ceil((hi[i] - lo[i]) / step)) + 1 for i in range(3)]
    vol = np.empty((nx, ny, nz), np.float32)
    xs = lo[0] + np.arange(nx) * step; zs = lo[2] + np.arange(nz) * step
    for j0 in range(0, ny, slab):
        j1 = min(ny, j0 + slab); ys = lo[1] + np.arange(j0, j1) * step
        X, Y, Z = np.meshgrid(xs, ys, zs, indexing='ij')
        P = np.stack([X.ravel(), Y.ravel(), Z.ravel()], 1).astype(np.float32)
        vol[:, j0:j1, :] = sdf(P).reshape(nx, j1 - j0, nz)
    v, f, n, _ = marching_cubes(vol, 0.0, spacing=(step, step, step))
    v = v + lo
    return v.astype(np.float32), f.astype(np.int64)


def to_blender(name, v, f):
    me = bpy.data.meshes.new(name)
    me.from_pydata(v.tolist(), [], f.tolist())
    me.update(); me.validate()
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    return ob


def activate(ob):
    for o in bpy.context.scene.objects: o.select_set(False)
    ob.select_set(True); bpy.context.view_layer.objects.active = ob


def decimate(ob, target_tris, sym=True):
    activate(ob)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.remove_doubles(threshold=0.0005); bpy.ops.object.mode_set(mode='OBJECT')
    n = len(ob.data.polygons)
    m = ob.modifiers.new('dec', 'DECIMATE'); m.ratio = min(1.0, target_tris / n); m.use_collapse_triangulate = True
    if sym: m.use_symmetry = True; m.symmetry_axis = 'X'
    bpy.ops.object.modifier_apply(modifier='dec')
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.quads_convert_to_tris(); bpy.ops.object.mode_set(mode='OBJECT')


def mesh_arrays(ob):
    me = ob.data
    v = np.zeros(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', v)
    f = np.zeros(len(me.polygons) * 3, np.int64); me.polygons.foreach_get('vertices', f)
    return v.reshape(-1, 3), f.reshape(-1, 3)


def apose_joints(J):
    """bone heads/tails for Blender in the A-pose"""
    def rot(p, piv, ang):
        d = np.array(p) - piv; c, s = math.cos(ang), math.sin(ang)
        return (piv + np.array([d[0] * c - d[1] * s, d[0] * s + d[1] * c, d[2]])).tolist()
    sh, thx = J['sh'], J['thx']; out = {}
    out['hips'] = ([0, 0.95, 0], [0, 1.05, 0]); out['spine'] = ([0, 1.05, 0], [0, 1.3, 0]); out['chest'] = ([0, 1.3, 0], [0, 1.6, 0]); out['head'] = ([0, 1.6, 0], [0, 1.86, 0.02])
    for s, p in ((1, 'l'), (-1, 'r')):
        piv = np.array([s * sh, 1.52, 0]); a = s * C.ARM_A
        sh_, el, wr, tip = [s * sh, 1.52, 0], [s * sh, 1.23, 0], [s * sh, 0.97, 0], [s * (sh + 0.01), 0.86, 0.015]
        out[p + 'UA'] = (rot(sh_, piv, a), rot(el, piv, a)); out[p + 'FA'] = (rot(el, piv, a), rot(wr, piv, a)); out[p + 'Hand'] = (rot(wr, piv, a), rot(tip, piv, a))
        piv = np.array([s * thx, 0.91, 0]); a = s * C.LEG_A
        out[p + 'Th'] = (rot([s * thx, 0.91, 0], piv, a), rot([s * thx, 0.48, 0], piv, a)); out[p + 'Sh'] = (rot([s * thx, 0.48, 0], piv, a), rot([s * thx, 0.07, 0.03], piv, a))
    return out


def auto_weights(ob, J, K=10.0):
    for v in ob.data.vertices: v.co *= K
    arm = bpy.data.armatures.new('rig'); ao = bpy.data.objects.new('rig', arm); bpy.context.scene.collection.objects.link(ao)
    activate(ao); bpy.ops.object.mode_set(mode='EDIT')
    par = {'spine': 'hips', 'chest': 'spine', 'head': 'chest', 'lUA': 'chest', 'rUA': 'chest', 'lFA': 'lUA', 'rFA': 'rUA', 'lHand': 'lFA', 'rHand': 'rFA', 'lTh': 'hips', 'rTh': 'hips', 'lSh': 'lTh', 'rSh': 'rTh'}
    jt = apose_joints(J)
    for name, (h, t) in jt.items():
        eb = arm.edit_bones.new(name); eb.head = Vector(h) * K; eb.tail = Vector(t) * K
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
    return W


def top4(W):
    idx = np.argsort(-W, axis=1)[:, :4]
    w = np.take_along_axis(W, idx, 1); w[w < 0.02] = 0
    s = w.sum(1, keepdims=True); bad = s[:, 0] < 1e-6
    w = np.where(s > 0, w / np.maximum(s, 1e-9), 0)
    return idx, w, bad


def lbs_to_rest(V, W, J):
    """undo the A-pose: rotate arm and leg chains back about their joints, blended by weight"""
    out = np.zeros_like(V); tot = np.zeros(len(V), np.float32)
    chains = {'core': ['root', 'hips', 'spine', 'chest', 'head'], 'armL': ['lUA', 'lFA', 'lHand'], 'armR': ['rUA', 'rFA', 'rHand'], 'legL': ['lTh', 'lSh'], 'legR': ['rTh', 'rSh']}
    for ch, bl in chains.items():
        w = W[:, [BI[b] for b in bl]].sum(1)
        out += C.chain_xform(V, ch, J, True) * w[:, None]; tot += w
    return out / np.maximum(tot, 1e-6)[:, None]


def project(V, sdf, iters=8, eps=1e-3):
    V = V.copy()
    for _ in range(iters):
        d = sdf(V)
        g = np.stack([(sdf(V + np.array([eps, 0, 0], np.float32)) - sdf(V - np.array([eps, 0, 0], np.float32))),
                      (sdf(V + np.array([0, eps, 0], np.float32)) - sdf(V - np.array([0, eps, 0], np.float32))),
                      (sdf(V + np.array([0, 0, eps], np.float32)) - sdf(V - np.array([0, 0, eps], np.float32)))], 1)
        g /= np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9)
        V -= (np.clip(d, -0.03, 0.03))[:, None] * g
    return V


def stage_mesh():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    base = dict(sex='m', build='avg')
    if os.path.exists(CACHE + 'body_mc.npz'):
        z = np.load(CACHE + 'body_mc.npz'); v, f = z['v'], z['f']
    else:
        log('sculpting body')
        v, f = grid_mesh(C.body_sdf(base, 'A'), (-0.84, -0.04, -0.21), (0.84, 1.9, 0.25), 0.004)
        np.savez(CACHE + 'body_mc.npz', v=v, f=f)
    log('marching cubes', len(v), 'verts', len(f), 'tris')
    ob = to_blender('body', v, f); decimate(ob, 7600)
    V, F = mesh_arrays(ob); log('decimated', len(V), len(F))
    W = auto_weights(ob, C.joints(base))
    log('weights; unweighted verts:', int((W.sum(1) < 1e-4).sum()))
    np.savez(CACHE + 'body_A.npz', V=V, F=F, W=W)


# ---------------- UV charts: cylinders per body part laid into a 1024 atlas ----------------
RECT = {'head': (0, 0.5, 0.5, 0.5), 'torso': (0.5, 0.5, 0.5, 0.5), 'armL': (0, 0.25, 0.25, 0.25), 'armR': (0.25, 0.25, 0.25, 0.25),
        'legL': (0.5, 0.25, 0.25, 0.25), 'legR': (0.75, 0.25, 0.25, 0.25), 'hair': (0, 0, 0.5, 0.25), 'beard': (0.5, 0, 0.25, 0.25)}
CHART_OF = {'root': 'torso', 'hips': 'torso', 'spine': 'torso', 'chest': 'torso', 'head': 'head', 'lUA': 'armL', 'lFA': 'armL', 'lHand': 'armL',
            'rUA': 'armR', 'rFA': 'armR', 'rHand': 'armR', 'lTh': 'legL', 'lSh': 'legL', 'rTh': 'legR', 'rSh': 'legR'}


def cyl_uv(P, chart):
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    if chart in ('head', 'hair', 'beard'): a = np.arctan2(x, z); v = (y - 1.42) / 0.5 if chart != 'head' else (y - 1.5) / 0.42
    elif chart == 'torso': a = np.arctan2(x, z + 0.01); v = (y - 0.76) / 0.92
    elif chart == 'armL': a = np.arctan2(z, x - 0.228); v = (y - 0.82) / 0.78
    elif chart == 'armR': a = np.arctan2(z, -(x + 0.228)); v = (y - 0.82) / 0.78
    elif chart == 'legL': a = np.arctan2(z, x - 0.1); v = (y + 0.02) / 1.02
    elif chart == 'legR': a = np.arctan2(z, -(x + 0.1)); v = (y + 0.02) / 1.02
    if chart == 'beard': v = (y - 1.55) / 0.2
    return a / (2 * np.pi) + 0.5, np.clip(v, 0, 1)


def chart_split(V, F, charts_per_tri):
    """per-triangle chart + seam handling -> new vertex list (index into V), uvs in atlas space"""
    keymap = {}; src = []; uvs = []; nf = []
    for t, tri in enumerate(F):
        ch = charts_per_tri[t]
        u, v = cyl_uv(V[tri], ch)
        wrap = u.max() - u.min() > 0.5
        out = []
        for k in range(3):
            uu = u[k] + (1.0 if wrap and u[k] < 0.5 else 0.0)
            key = (int(tri[k]), ch, uu > 1.0)
            if key not in keymap:
                x0, y0, w, h = RECT[ch]
                keymap[key] = len(src); src.append(int(tri[k])); uvs.append((x0 + (0.03 + 0.94 * uu) * w, y0 + (0.02 + 0.96 * v[k]) * h))
            out.append(keymap[key])
        nf.append(out)
    return np.array(src), np.array(uvs, np.float32), np.array(nf, np.int64)


def vertex_normals(V, F):
    n = np.zeros_like(V); fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    for k in range(3): np.add.at(n, F[:, k], fn)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)


def vertex_ao(V, F, N, rays=40, dist=0.22):
    bvh = BVHTree.FromPolygons([tuple(map(float, v)) for v in V], [tuple(map(int, f)) for f in F])
    rng = np.random.default_rng(3); ao = np.zeros(len(V), np.float32)
    dirs = rng.normal(size=(rays, 3)); dirs /= np.linalg.norm(dirs, axis=1, keepdims=True)
    for i in range(len(V)):
        n = N[i]; o = V[i] + n * 0.002; hit = 0.0; tot = 0.0
        for d in dirs:
            c = float(d @ n)
            if c <= 0: d = -d; c = -c
            loc, _, _, dd = bvh.ray_cast(Vector(o), Vector(d), dist)
            tot += c
            if loc is not None: hit += c * (1 - dd / dist) ** 0.5
        ao[i] = 1 - hit / max(tot, 1e-6)
    return ao


def small_mesh(sdf, lo, hi, step, tris, name):
    v, f = grid_mesh(sdf, lo, hi, step)
    ob = to_blender(name, v, f); decimate(ob, tris)
    V, F = mesh_arrays(ob)
    return V, F


# ---------------- texture: paint each texel from its 3D rest position ----------------
TS = 1024
REG = dict(skin=0, hair=1, body=2, arms=3, fore=4, legs=5, legs2=6, feet=7, leather=8, metal=9, brass=10, lips=11, stubble=12, brow=13, iris=14, eyewhite=15)


def hnoise(p, f, seed=0):
    q = p * f + seed
    return (np.sin(q[:, 0] * 1.7 + np.sin(q[:, 1] * 2.3)) * np.sin(q[:, 1] * 1.9 + np.sin(q[:, 2] * 2.1)) * np.sin(q[:, 2] * 2.2 + np.sin(q[:, 0] * 1.3)))


def paint_body(P, Nn, chart, U):
    n = len(P); x, y, z = P[:, 0], P[:, 1], P[:, 2]
    R = np.full(n, 0.5, np.float32); G = np.full(n, REG['skin'], np.int32); B = np.full(n, 0.18, np.float32)
    weave = 0.5 + 0.035 * np.sin(U[:, 0] * TS * 1.6) * np.sin(U[:, 1] * TS * 1.6)
    if chart == 'torso':
        neck = 1.535 - 0.045 * np.clip((z - 0.02) / 0.08, 0, 1)
        body = y < neck
        G[body] = REG['body']; G[y < 1.0] = REG['legs']
        a = np.arctan2(x, z + 0.01)
        cloth = body
        R[cloth] = weave[cloth] + 0.05 * hnoise(P[cloth], 60) - 0.07 * np.clip(np.sin(y[cloth] * 140 + x[cloth] * 30), 0, 1) * np.clip(1 - np.abs(y[cloth] - 1.06) / 0.07, 0, 1)
        seam = (np.abs(np.abs(a) - np.pi / 2) < 0.03) & cloth
        R[seam] = 0.36
        R[cloth & (np.abs(y - neck) < 0.006)] = 0.38
        R[cloth & (np.abs(y - 1.0) < 0.005)] = 0.38
        B[cloth] = 0.04
    elif chart in ('armL', 'armR'):
        G[:] = REG['arms']; G[y < 1.23] = REG['fore']; G[y < 0.985] = REG['skin']
        cl = y >= 0.985
        R[cl] = weave[cl] - 0.08 * np.clip(np.sin(y[cl] * 260 + z[cl] * 80), 0, 1) * np.clip(1 - np.abs(y[cl] - 1.23) / 0.05, 0, 1)
        R[cl & (np.abs(y - 1.23) < 0.005)] = 0.38; R[cl & (np.abs(y - 0.99) < 0.006)] = 0.38
        B[cl] = 0.04
        hand = y < 0.985
        R[hand] = 0.5 - 0.05 * np.clip(np.sin(y[hand] * 400), 0, 1) * (y[hand] < 0.9)
    elif chart in ('legL', 'legR'):
        G[:] = REG['legs']; G[y < 0.49] = REG['legs2']
        foot = (y < 0.1) | ((y < 0.135) & (z > 0.045))
        G[foot] = REG['feet']
        cl = ~foot
        R[cl] = weave[cl] - 0.07 * np.clip(np.sin(y[cl] * 220 + z[cl] * 60), 0, 1) * np.clip(1 - np.abs(y[cl] - 0.49) / 0.05, 0, 1)
        side = (np.abs(np.arctan2(z, np.abs(x) - 0.1)) < 0.06) & cl
        R[side] = 0.38
        R[cl & (np.abs(y - 0.49) < 0.005)] = 0.4
        B[cl] = 0.04
        R[foot] = 0.48 + 0.05 * hnoise(P[foot], 90, 3) - 0.1 * (np.abs(y[foot] - 0.1) < 0.006); B[foot] = 0.32
        R[foot & (y < 0.016)] = 0.22
    elif chart == 'head':
        R[:] = 0.5 + 0.02 * hnoise(P, 200)
        ax = np.abs(x); front = z > 0.05
        # eyes: whites in the lid opening, iris, pupil, a dark lash line
        ex = ax - 0.034; ey = y - 1.7565
        ap = (ex / 0.0135) ** 2 + (ey / 0.0064) ** 2
        G[front & (ap < 1)] = REG['eyewhite']; B[front & (ap < 1)] = 0.6
        ir = np.hypot(ex, ey)
        G[front & (ap < 1) & (ir < 0.0058)] = REG['iris']
        R[front & (ap < 1) & (ir < 0.0025)] = 0.15
        R[front & (ap < 1) & (ir >= 0.0025) & (ir < 0.0058)] = 0.42 + ir[front & (ap < 1) & (ir >= 0.0025) & (ir < 0.0058)] * 20
        lash = front & (ap >= 1) & (ap < 1.7) & (ey > -0.002)
        R[lash] = 0.25; G[lash] = REG['brow']
        # brows
        bx = (ax - 0.04) / 0.026
        bro = front & ((bx ** 2 + ((y - 1.7805 + 0.0025 * bx ** 2) / 0.0048) ** 2) < 1)
        G[bro] = REG['brow']; R[bro] = 0.45 + 0.08 * np.sin(x[bro] * 1500)
        # lips and mouth
        lp = front & (z > 0.08) & (((x / 0.023) ** 2 + ((y - 1.6725) / 0.0088) ** 2) < 1)
        G[lp] = REG['lips']; B[lp] = 0.4
        R[lp & (np.abs(y - 1.6725) < 0.0012)] = 0.18
        nos = front & (z > 0.1) & ((((ax - 0.0078) / 0.0032) ** 2 + ((y - 1.7045) / 0.0022) ** 2) < 1)
        R[nos] = 0.22
        # stubble / beard shadow (only tinted on men)
        jaw = (y < 1.705 - 0.025 * np.clip(ax / 0.06, 0, 1)) & (y > 1.585) & (z > -0.015) & (G == REG['skin'])
        stache = (y > 1.678) & (y < 1.698) & (ax < 0.03) & (z > 0.08) & (G == REG['skin'])
        G[jaw | stache] = REG['stubble']
        G[y < 1.585] = REG['skin']
    return R, G, B


def age_marks(P, R, chart):
    """wrinkles, folds and liver spots for the aged atlas"""
    x, y, z = P[:, 0], P[:, 1], P[:, 2]; ax = np.abs(x)
    if chart == 'head':
        front = z > 0.05
        yy = y - 1.792 + 0.9 * x * x
        fl = front & (yy > 0) & (yy < 0.032) & (ax < 0.06) & (np.abs(((yy / 0.0075) % 1.0) - 0.5) < 0.13)
        R[fl] -= 0.09
        ang = np.arctan2(y - 1.757, ax - 0.05)
        cf = front & (ax > 0.05) & (ax < 0.068) & (np.abs(y - 1.757) < 0.012) & (np.abs(((ang / 0.28) % 1.0) - 0.5) < 0.12)
        R[cf] -= 0.08
        bag = front & (np.abs(((ax - 0.034) / 0.016) ** 2 + ((y - 1.745) / 0.006) ** 2 - 1) < 0.35)
        R[bag] -= 0.07
        # nose-to-mouth folds
        t = np.clip((1.705 - y) / 0.04, 0, 1); fx = 0.017 + t * 0.013
        nl = front & (y < 1.708) & (y > 1.662) & (np.abs(ax - fx) < 0.0018)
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


def paint_part(P, chart, U):
    n = len(P); R = np.full(n, 0.5, np.float32); B = np.full(n, 0.25, np.float32)
    if chart == 'hair':
        a = np.arctan2(P[:, 0], P[:, 2])
        R = 0.5 + 0.1 * np.sin(a * 140 + np.sin(P[:, 1] * 40) * 3) + 0.05 * np.sin(a * 400 + P[:, 1] * 30)
    else:
        R = 0.5 + 0.07 * hnoise(P, 400) + 0.04 * np.sin(P[:, 1] * 900)
    return R, np.full(n, REG['hair'], np.int32), B


def raster(tex, P2, P3, N3, fn):
    """rasterise triangles in uv space; fn(points, normals, uvs) -> (R, G, B)"""
    for t in range(len(P2)):
        uv = P2[t] * TS; x0, y0 = np.floor(uv.min(0)).astype(int) - 1; x1, y1 = np.ceil(uv.max(0)).astype(int) + 1
        x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, TS - 1), min(y1, TS - 1)
        if x1 < x0 or y1 < y0: continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        q = np.stack([X.ravel(), Y.ravel()], 1)
        a, b, c = uv; v0, v1 = b - a, c - a; d = v0[0] * v1[1] - v1[0] * v0[1]
        if abs(d) < 1e-9: continue
        w1 = ((q[:, 0] - a[0]) * v1[1] - v1[0] * (q[:, 1] - a[1])) / d; w2 = (v0[0] * (q[:, 1] - a[1]) - (q[:, 0] - a[0]) * v0[1]) / d; w0 = 1 - w1 - w2
        m = (w0 > -0.08) & (w1 > -0.08) & (w2 > -0.08)
        if not m.any(): continue
        W = np.stack([w0[m], w1[m], w2[m]], 1)
        p = W @ P3[t]; nn = W @ N3[t]
        Rr, Gg, Bb = fn(p, nn, q[m] / TS)
        px = q[m].astype(int); row = TS - 1 - px[:, 1]
        tex[row, px[:, 0], 0] = np.clip(Rr * 255, 0, 255); tex[row, px[:, 0], 1] = Gg * 16 + 8; tex[row, px[:, 0], 2] = np.clip(Bb * 255, 0, 255); tex[row, px[:, 0], 3] = 255


def fill_cloth(tex):
    """the spare corner: swatches for clothing built in the game (garment cloth, leather, mail, brass)"""
    sw = [((0.75, 0.0), REG['body'], 'cloth'), ((0.875, 0.0), REG['leather'], 'leather'), ((0.75, 0.125), REG['metal'], 'mail'), ((0.875, 0.125), REG['brass'], 'brass')]
    s = TS // 8; yy, xx = np.mgrid[0:s, 0:s].astype(np.float32)
    rng = np.random.default_rng(5)
    for (u0, v0), reg, kind in sw:
        if kind == 'cloth': r = 0.5 + 0.04 * np.sin(xx * 1.6) * np.sin(yy * 1.6) + 0.03 * np.sin(yy * 0.2 + np.sin(xx * 0.05) * 3); g = 0.04
        elif kind == 'leather': r = 0.5 + 0.05 * np.sin(xx * 0.4 + np.sin(yy * 0.3) * 2) * np.sin(yy * 0.37); g = 0.3
        elif kind == 'mail': r = 0.45 + 0.2 * (np.abs(np.sin(xx * 0.9 + (np.floor(yy / 3.5) % 2) * 1.57) * np.sin(yy * 0.9)) ** 0.5); g = 0.7
        else: r = 0.55 + 0.05 * rng.standard_normal((s, s)); g = 0.7
        x0 = int(u0 * TS); y0 = TS - int(v0 * TS) - s
        tex[y0:y0 + s, x0:x0 + s, 0] = np.clip(r * 255, 0, 255); tex[y0:y0 + s, x0:x0 + s, 1] = reg * 16 + 8; tex[y0:y0 + s, x0:x0 + s, 2] = g * 255; tex[y0:y0 + s, x0:x0 + s, 3] = 255


def dilate(tex, iters=6):
    import cv2
    m = tex[..., 3] > 0
    for _ in range(iters):
        grown = cv2.dilate(tex, np.ones((3, 3), np.uint8)); gm = cv2.dilate(m.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
        new = gm & ~m; tex[new] = grown[new]; m = gm
    return tex


def stage_all():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    z = np.load(CACHE + 'body_A.npz'); VA, F, W = z['V'], z['F'], z['W']
    Jm = C.joints(dict(sex='m', build='avg'))
    # stray verts get the nearest bone
    jt = apose_joints(Jm); bad = W.sum(1) < 1e-4
    if bad.any():
        segs = [(BI[n], np.array(h), np.array(t)) for n, (h, t) in jt.items()]
        for i in np.where(bad)[0]:
            p = VA[i]; best = min(segs, key=lambda s: np.linalg.norm(p - (s[1] + np.clip((p - s[1]) @ (s[2] - s[1]) / ((s[2] - s[1]) @ (s[2] - s[1])), 0, 1) * (s[2] - s[1]))))
            W[i, best[0]] = 1
    W = W / W.sum(1, keepdims=True)
    log('variants')
    variants = {}
    for key, prm in (('f', dict(sex='f', build='avg')), ('slim', dict(sex='m', build='slim')), ('stout', dict(sex='m', build='stout')), ('old', dict(sex='m', build='avg', age='old'))):
        Vk = project(VA, C.body_sdf(prm, 'A'))
        variants[key] = lbs_to_rest(Vk, W, C.joints(prm))
    V0 = lbs_to_rest(VA, W, Jm)
    deltas = {k: (v - V0).astype(np.float32) for k, v in variants.items()}
    log('max deltas', {k: float(np.abs(d).max()) for k, d in deltas.items()})
    # charts
    dom = np.array([CHART_OF[BONES[i]] for i in W.argmax(1)])
    tri_ch = []
    for tri in F:
        c = list(dom[tri]); tri_ch.append(max(set(c), key=c.count))
    src, UV, F2 = chart_split(V0, F, tri_ch)
    log('body', len(V0), '->', len(src), 'verts after uv split', len(F2), 'tris')
    N0 = vertex_normals(V0, F)
    log('ao')
    AO = vertex_ao(V0, F, N0)
    idx, wt, _ = top4(W)
    meshes = {}
    meshes['body'] = dict(src=src, pos=V0[src], dF=deltas['f'][src], dSlim=deltas['slim'][src], dStout=deltas['stout'][src], dOld=deltas['old'][src], uv=UV, ao=AO[src], si=idx[src], sw=wt[src], index=F2)
    # texture
    tex = np.zeros((TS, TS, 4), np.uint8)
    log('painting body')
    tri_ch2 = [None] * len(F2)
    keyc = {}
    for t, tri in enumerate(F): tri_ch2[t] = tri_ch[t]
    P2 = UV[F2]; P3 = V0[src][F2]; N3 = N0[src][F2]
    texOld = np.zeros((TS, TS, 4), np.uint8)
    for ch in ('head', 'torso', 'armL', 'armR', 'legL', 'legR'):
        sel = [t for t in range(len(F2)) if tri_ch2[t] == ch]
        raster(tex, P2[sel], P3[sel], N3[sel], lambda p, n, u, ch=ch: paint_body(p, n, ch, u))
        def aged(p, n, u, ch=ch):
            R, G, B = paint_body(p, n, ch, u); skin = (G == REG['skin']) | (G == REG['stubble']) | (G == REG['lips'])
            R2 = age_marks(p, R.copy(), ch); R = np.where(skin, R2, R); return R, G, B
        raster(texOld, P2[sel], P3[sel], N3[sel], aged)
    # hair and beards
    for style in ('short', 'crop', 'long', 'braid', 'bun', 'wild', 'tonsure', 'ponytail', 'bob', 'flowing', 'curly'):
        V, Fh = small_mesh(C.hair_sdf(style), (-0.15, 1.42, -0.2), (0.15, 1.93, 0.16), 0.003, 1100 if style in ('long', 'wild', 'braid', 'flowing', 'curly', 'bob', 'ponytail') else 800, 'hair_' + style)
        src_h, UVh, Fh2 = chart_split(V, Fh, ['hair'] * len(Fh))
        Nh = vertex_normals(V, Fh)
        aoh = np.clip(0.55 + 0.45 * np.clip((V[:, 1] - 1.5) / 0.3, 0, 1), 0, 1)
        meshes['hair_' + style] = dict(src=src_h, pos=V[src_h], uv=UVh, ao=aoh[src_h], index=Fh2)
        raster(tex, UVh[Fh2], V[src_h][Fh2], Nh[src_h][Fh2], lambda p, n, u: paint_part(p, 'hair', u))
        log('hair', style, len(src_h), len(Fh2))
    for style in ('moustache', 'short', 'full', 'goatee', 'forked'):
        V, Fb = small_mesh(C.beard_sdf(style), (-0.1, 1.53, -0.05), (0.1, 1.75, 0.15), 0.002, 260 if style in ('moustache', 'goatee') else 600, 'beard_' + style)
        src_b, UVb, Fb2 = chart_split(V, Fb, ['beard'] * len(Fb))
        Nb = vertex_normals(V, Fb)
        meshes['beard_' + style] = dict(src=src_b, pos=V[src_b], uv=UVb, ao=np.full(len(src_b), 0.9, np.float32), index=Fb2)
        raster(tex, UVb[Fb2], V[src_b][Fb2], Nb[src_b][Fb2], lambda p, n, u: paint_part(p, 'beard', u))
        log('beard', style, len(src_b), len(Fb2))
    for kind in ('coif', 'hood', 'cap', 'straw', 'beret', 'wimple'):
        lo, hi = ((-0.24, 1.48, -0.27), (0.24, 1.94, 0.24)) if kind == 'straw' else ((-0.17, 1.46, -0.27), (0.17, 1.94, 0.17))
        V, Fh = small_mesh(C.hat_sdf(kind), lo, hi, 0.003, 1100 if kind in ('straw', 'wimple') else 900, 'hat_' + kind)
        src_h = np.arange(len(V)); Nh = vertex_normals(V, Fh)
        aoh = np.clip(0.6 + 0.4 * np.clip((V[:, 1] - 1.55) / 0.25, 0, 1), 0, 1)
        meshes['hat_' + kind] = dict(src=src_h, pos=V, uv=np.zeros((len(V), 2), np.float32), ao=aoh, index=Fh)
        log('hat', kind, len(V), len(Fh))
    fill_cloth(tex)
    tex = dilate(tex)
    import cv2
    save_atomic(OUT + 'body.png', img=cv2.cvtColor(tex, cv2.COLOR_RGBA2BGRA))
    # the aged atlas shares everything but the skin
    sk = texOld[..., 3] > 0; old = tex.copy(); old[sk, 0] = texOld[sk, 0]
    save_atomic(OUT + 'body_old.png', img=cv2.cvtColor(dilate(old), cv2.COLOR_RGBA2BGRA))
    # export: one binary blob + a json table of contents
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
        for k in ('dF', 'dSlim', 'dStout', 'dOld'):
            if k in m: e[k] = put(m[k], np.float32)
        e['src'] = put(m['src'], np.uint16)
        if 'si' in m: e['si'] = put(m['si'], np.uint8); e['sw'] = put(np.round(m['sw'] * 255), np.uint8)
        toc[name] = e
    save_atomic(OUT + 'chars.bin', bytes(blob))
    save_atomic(OUT + 'chars.json', js={'meshes': toc, 'regions': REG, 'tex': 'body.png', 'size': TS})
    log('wrote', len(blob), 'bytes')


if __name__ == '__main__':
    stage = sys.argv[1] if len(sys.argv) > 1 else 'mesh'
    if stage == 'mesh': stage_mesh()
    if stage == 'all': stage_all()
