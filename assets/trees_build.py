"""Builds Blightwick's trees and bushes with Blender.

Wood: a branch skeleton turned into one continuous mesh by Blender's Skin modifier, smoothed by Subdivision Surface.
Crowns: overlapping lumpy spheres fused into one leaf mass by a voxel Remesh, then Decimate.
Edges: cut-out leaf cards scattered over the crown surface so the silhouette reads as foliage.
Firs: stacked skirts with ragged hems and hanging boughs.

Each variant has two parts: 'solid' (opaque wood and leaf mass) and 'cards' (alpha-cut foliage).
Writes models/trees.json + models/trees.bin (game coordinates: metres, y up, base at the origin).
usage: blender-python trees_build.py [preview.png]
"""
import sys, os, json, math
import numpy as np
import bpy

OUT = '/home/claude/blightwick/models/'
ATL = ['grass', 'dirt', 'cobble', 'stone', 'plaster', 'timber', 'planks', 'thatch', 'tiles', 'bark', 'hay', 'rock', 'white', 'leaves', 'pine', 'cloth',
       'blades', 'brick', 'slate', 'mud', 'metal', 'mossstone', 'litter', 'gravel', 'sand', 'flowers', 'fern', 'bushleaf', 'shingles', 'darkwood', 'linen', 'reeds',
       'canopy', 'needles']
T = {k: i for i, k in enumerate(ATL)}


def log(*a):
    print('[trees]', *a, flush=True)


# ---------------- Blender plumbing (game y-up <-> Blender z-up) ----------------
def to_b(p):
    return (float(p[0]), float(-p[2]), float(p[1]))


def from_b(a):
    a = np.asarray(a, np.float64)
    return np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1)


def new_obj(verts, edges=(), faces=()):
    me = bpy.data.meshes.new('m'); me.from_pydata([to_b(v) for v in verts], list(edges), [list(map(int, f)) for f in faces]); me.update()
    ob = bpy.data.objects.new('m', me); bpy.context.scene.collection.objects.link(ob)
    return ob


def evaluate(ob):
    dg = bpy.context.evaluated_depsgraph_get(); oe = ob.evaluated_get(dg); me = oe.to_mesh(); me.calc_loop_triangles()
    V = from_b(np.array([v.co[:] for v in me.vertices])); F = np.array([t.vertices[:] for t in me.loop_triangles], np.int64)
    oe.to_mesh_clear()
    bpy.data.objects.remove(ob, do_unlink=True)
    return V, F


def decimate_to(ob, target):
    dg = bpy.context.evaluated_depsgraph_get(); oe = ob.evaluated_get(dg); me = oe.to_mesh(); me.calc_loop_triangles(); n = len(me.loop_triangles); oe.to_mesh_clear()
    if n > target:
        d = ob.modifiers.new('dec', 'DECIMATE'); d.ratio = target / n
    return ob


def skin_wood(nodes, edges, radii, subsurf=1, target=600):
    ob = new_obj(nodes, edges)
    m = ob.modifiers.new('skin', 'SKIN'); m.branch_smoothing = 0.6; m.use_smooth_shade = True
    sv = ob.data.skin_vertices[0].data
    for i, r in enumerate(radii):
        sv[i].radius = (r, r)
    sv[0].use_root = True
    if subsurf:
        s = ob.modifiers.new('sub', 'SUBSURF'); s.levels = subsurf; s.render_levels = subsurf
    decimate_to(ob, target)
    return evaluate(ob)


def icosphere(sub):
    t = (1 + 5 ** 0.5) / 2
    V = [(-1, t, 0), (1, t, 0), (-1, -t, 0), (1, -t, 0), (0, -1, t), (0, 1, t), (0, -1, -t), (0, 1, -t), (t, 0, -1), (t, 0, 1), (-t, 0, -1), (-t, 0, 1)]
    F = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
    V = [np.array(v, float) / np.linalg.norm(v) for v in V]
    for _ in range(sub):
        cache = {}; F2 = []
        def mid(a, b):
            k = (min(a, b), max(a, b))
            if k not in cache:
                m = V[a] + V[b]; V.append(m / np.linalg.norm(m)); cache[k] = len(V) - 1
            return cache[k]
        for a, b, c in F:
            ab, bc, ca = mid(a, b), mid(b, c), mid(c, a)
            F2 += [(a, ab, ca), (b, bc, ab), (c, ca, bc), (ab, bc, ca)]
        F = F2
    return np.array(V), np.array(F)


def wobble(P, seed, amp, freq):
    r = np.random.default_rng(seed)
    out = np.zeros(len(P))
    for _ in range(7):
        d = r.normal(size=3); d /= np.linalg.norm(d)
        out += np.sin(P @ d * freq * r.uniform(0.7, 1.6) + r.uniform(0, 6.3))
    return out / 7 * amp


def leaf_mass(spheres, seed, voxel, target):
    """union of lumpy spheres as one closed surface"""
    IV, IF = icosphere(3)
    allV, allF = [], []
    for k, (c, rad, sq) in enumerate(spheres):
        P = IV * rad
        P = P * (1 + wobble(IV, seed + k, 0.16, 3.2))[:, None]
        P[:, 1] *= sq
        allF.append(IF + sum(len(v) for v in allV)); allV.append(P + np.array(c))
    ob = new_obj(np.concatenate(allV), (), np.concatenate(allF))
    rm = ob.modifiers.new('rm', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = voxel; rm.use_smooth_shade = True
    sm = ob.modifiers.new('sm', 'SMOOTH'); sm.iterations = 4; sm.factor = 0.5
    decimate_to(ob, target)
    return evaluate(ob)


# ---------------- mesh helpers ----------------
def vnormals(V, F):
    N = np.zeros_like(V)
    fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    for k in range(3):
        np.add.at(N, F[:, k], fn)
    return N / (np.linalg.norm(N, axis=1, keepdims=True) + 1e-9)


def unweld_box_uv(V, F, N, scale, vertical_grain=True):
    """split per face and project each face's UVs from the axis it faces most (bark grain stays vertical)"""
    P = V[F].reshape(-1, 3); Nn = N[F].reshape(-1, 3)
    fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]); ax = np.argmax(np.abs(fn), 1)
    ax = np.repeat(ax, 3)
    U = np.zeros((len(P), 2))
    m0, m1, m2 = ax == 0, ax == 1, ax == 2
    U[m0] = np.stack([P[m0, 2], P[m0, 1]], 1); U[m1] = np.stack([P[m1, 0], P[m1, 2]], 1); U[m2] = np.stack([P[m2, 0], P[m2, 1]], 1)
    return P, Nn, U / scale, np.arange(len(P)).reshape(-1, 3)


class Part:
    def __init__(self):
        self.p, self.n, self.u, self.c, self.t, self.i = [], [], [], [], [], []
        self.nv = 0

    def add(self, P, N, U, C, tile, F):
        P = np.asarray(P, np.float32); self.p.append(P); self.n.append(np.asarray(N, np.float32)); self.u.append(np.asarray(U, np.float32))
        C = np.asarray(C, np.float32)
        if C.ndim == 1:
            C = np.tile(C, (len(P), 1))
        self.c.append(C); self.t.append(np.full(len(P), tile, np.float32)); self.i.append(np.asarray(F, np.int64) + self.nv); self.nv += len(P)

    def arrays(self):
        if not self.p:
            return None
        return dict(pos=np.concatenate(self.p), nrm=np.concatenate(self.n), uv=np.concatenate(self.u), col=np.concatenate(self.c), t=np.concatenate(self.t), idx=np.concatenate(self.i).astype(np.uint32))


def add_wood(part, V, F, col, tile='bark'):
    N = vnormals(V, F)
    P, Nn, U, F2 = unweld_box_uv(V, F, N, 1.3)
    h = np.clip(P[:, 1] / 1.2, 0, 1)
    C = np.ones((len(P), 4)); C[:, :3] = np.array(col) * (0.72 + 0.28 * h)[:, None]
    part.add(P, Nn, U, C, T[tile], F2)


def add_mass(part, V, F, centres, tile, base, ylo, yhi, seed, uvs=1.4):
    """leaf mass: normals soften toward the nearest clump centre; lower and inner parts darker"""
    N = vnormals(V, F)
    C0 = np.array([c for c, _, _ in centres]); d = np.linalg.norm(V[:, None, :] - C0[None], axis=2); near = C0[np.argmin(d, 1)]
    R = V - near; R /= np.linalg.norm(R, axis=1, keepdims=True) + 1e-9
    Ns = N * 0.5 + R * 0.5; Ns /= np.linalg.norm(Ns, axis=1, keepdims=True) + 1e-9
    P, Nn, U, F2 = unweld_box_uv(V, F, Ns, uvs)
    h = np.clip((P[:, 1] - ylo) / max(yhi - ylo, 1e-3), 0, 1)
    rr = np.random.default_rng(seed)
    C = np.ones((len(P), 4)); C[:, :3] = np.array(base) * (0.5 + 0.55 * h ** 0.8)[:, None]
    C[:, 3] = 1.0
    part.add(P, Nn, U, C, T[tile], F2)
    return V, Ns


def add_cards(part, V, F, N, n, size, tile, base, ylo, yhi, seed, out=0.06, tilt=0.55):
    """cut-out leaf cards lying on the crown surface, tipped up to break the outline"""
    r = np.random.default_rng(seed)
    a = np.linalg.norm(np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]), axis=1); pr = a / a.sum()
    fi = r.choice(len(F), n, p=pr)
    for k in fi:
        w = r.dirichlet((1, 1, 1)); p = (V[F[k]] * w[:, None]).sum(0); nrm = (N[F[k]] * w[:, None]).sum(0); nrm /= np.linalg.norm(nrm)
        cn = nrm + r.normal(size=3) * tilt; cn /= np.linalg.norm(cn)
        ref = np.array([0, 1, 0]) if abs(cn[1]) < 0.9 else np.array([1, 0, 0])
        e1 = np.cross(cn, ref); e1 /= np.linalg.norm(e1); e2 = np.cross(cn, e1)
        th = r.uniform(0, 6.283); e1, e2 = e1 * math.cos(th) + e2 * math.sin(th), -e1 * math.sin(th) + e2 * math.cos(th)
        s = size * r.uniform(0.8, 1.2) / 2; c = p + nrm * out
        P = [c - e1 * s - e2 * s, c + e1 * s - e2 * s, c + e1 * s + e2 * s, c - e1 * s + e2 * s]
        h = np.clip((c[1] - ylo) / max(yhi - ylo, 1e-3), 0, 1)
        col = list(np.array(base) * (0.55 + 0.55 * h ** 0.8) * r.uniform(0.9, 1.1)) + [1.0]
        part.add(P, [nrm] * 4, [(0, 0), (1, 0), (1, 1), (0, 1)], col, T[tile], [(0, 1, 2), (0, 2, 3)])


# ---------------- broadleaf ----------------
def oak(seed, spread=1.0, tall=1.0, lean=0.0, dead=False):
    r = np.random.default_rng(seed)
    nodes, edges, radii = [], [], []
    def node(p, rad, parent=None):
        nodes.append(np.array(p, float)); radii.append(rad)
        if parent is not None:
            edges.append((parent, len(nodes) - 1))
        return len(nodes) - 1
    H = r.uniform(2.3, 3.0) * tall
    root = node((0, -0.35, 0), 0.5)
    prev = root; pos = np.array([0, -0.35, 0.0]); lean_d = np.array([math.cos(lean * 3), 0, math.sin(lean * 3)]) * lean
    trunk = []
    for k, (y, rad) in enumerate([(0.25, 0.42), (1.1, 0.36), (H * 0.75, 0.32), (H, 0.3)]):
        pos = np.array([pos[0] + r.normal() * 0.07 + lean_d[0] * 0.3, y, pos[2] + r.normal() * 0.07 + lean_d[2] * 0.3])
        prev = node(pos, rad, prev); trunk.append(prev)
    # root flare
    for a in np.linspace(0, 6.283, 5)[:-1] + r.uniform(0, 1):
        node((math.cos(a) * 0.75, -0.25, math.sin(a) * 0.75), 0.16, trunk[0])
    top = nodes[prev]
    crowns = []
    nl = r.integers(3, 5)
    for i in range(nl):
        a = i / nl * 6.283 + r.uniform(-0.4, 0.4)
        up = r.uniform(0.55, 1.0) * (1.25 if dead else 1)
        L = r.uniform(1.7, 2.5) * spread
        d = np.array([math.cos(a), up, math.sin(a)]); d /= np.linalg.norm(d)
        p = top.copy(); par = prev; rad = 0.21
        for s in range(3):
            dd = d + np.array([r.normal() * 0.15, 0.12 * s, r.normal() * 0.15]); dd /= np.linalg.norm(dd)
            p = p + dd * L / 3; rad *= 0.72; par = node(p, rad, par)
            if s == 1 or s == 2:
                for _ in range(r.integers(1, 3)):
                    b = dd + r.normal(size=3) * 0.6; b[1] = abs(b[1]) + 0.2; b /= np.linalg.norm(b)
                    tl = r.uniform(0.7, 1.2) * (1.2 if dead else 1)
                    q = node(p + b * tl * 0.55, rad * 0.55, par); q2 = node(p + b * tl, rad * 0.32, q)
                    crowns.append((nodes[q2] + np.array([0, 0.25, 0]), r.uniform(0.95, 1.3), 0.78))
        crowns.append((p + np.array([0, 0.35, 0]), r.uniform(1.25, 1.65), 0.8))
    if not dead:
        crowns.append((top + np.array([0, 2.3 * tall, 0]), r.uniform(1.6, 2.0) * spread ** 0.5, 0.82))
        for _ in range(2):
            a = r.uniform(0, 6.283)
            crowns.append((top + np.array([math.cos(a) * 1.1 * spread, 1.5, math.sin(a) * 1.1 * spread]), r.uniform(1.2, 1.5), 0.8))
    solid, cards = Part(), Part()
    V, F = skin_wood(nodes, edges, radii, 1, 420 if dead else 300)
    add_wood(solid, V, F, (0.74, 0.7, 0.66) if dead else (1.0, 1.0, 1.0))
    if not dead:
        ys = [c[1] for c, _, _ in crowns]; ylo, yhi = min(ys) - 1.4, max(ys) + 1.8
        Vm, Fm = leaf_mass(crowns, seed + 50, 0.24, 480)
        Vm, Nm = add_mass(solid, Vm, Fm, crowns, 'canopy', (0.95, 1.0, 0.9), ylo, yhi, seed + 51)
        add_cards(cards, Vm, Fm, Nm, 70, 1.25, 'leaves', (1.0, 1.04, 0.95), ylo, yhi, seed + 52)
    return solid, cards


# ---------------- firs ----------------
def fir(seed, height=9.5, girth=1.0):
    r = np.random.default_rng(seed)
    nodes = [(0, -0.3, 0), (0, 1.0, 0), (r.normal() * 0.05, height * 0.45, r.normal() * 0.05), (r.normal() * 0.05, height * 0.8, 0), (0, height, 0)]
    radii = [0.36 * girth, 0.3 * girth, 0.22 * girth, 0.12 * girth, 0.03]
    solid, cards = Part(), Part()
    V, F = skin_wood(nodes, [(0, 1), (1, 2), (2, 3), (3, 4)], radii, 1, 120)
    add_wood(solid, V, F, (0.86, 0.8, 0.74))
    tiers = r.integers(6, 8)
    S = 12
    for i in range(tiers):
        t = i / (tiers - 1)
        y0 = 1.5 + t * (height - 3.0); R = (2.6 * (1 - t) ** 0.85 + 0.5) * girth; h = 2.3 * (1 - 0.45 * t) * min(1, height / 9)
        ang = np.linspace(0, 6.283, S, endpoint=False) + r.uniform(0, 1)
        P = [(0, y0 + h, 0)]                                              # 0 apex
        for a in ang: P.append((math.cos(a) * R * 0.5, y0 + h * 0.52, math.sin(a) * R * 0.5))   # 1..S mid ring
        for k, a in enumerate(ang):                                       # S+1..2S ragged hem
            out = k % 2 == 0
            rr = R * (r.uniform(1.0, 1.15) if out else r.uniform(0.74, 0.84)); yy = y0 - (0.16 * R if out else -0.12 * h)
            P.append((math.cos(a) * rr, yy, math.sin(a) * rr))
        P.append((0, y0 + h * 0.3, 0))                                    # underside centre
        P = np.array(P); u = 2 * S + 1
        F = []
        for k in range(S):
            k2 = (k + 1) % S
            F += [(0, 1 + k2, 1 + k), (1 + k, 1 + k2, S + 1 + k2), (1 + k, S + 1 + k2, S + 1 + k), (u, S + 1 + k, S + 1 + k2)]
        F = np.array(F)
        P = P + (wobble(P, seed + i, 0.12, 1.8))[:, None] * np.array([1, 0.4, 1])
        N = vnormals(P, F)
        rad = P.copy(); rad[:, 1] = (rad[:, 1] - y0) * 0.6 + 0.5; rad /= np.linalg.norm(rad, axis=1, keepdims=True) + 1e-9
        Ns = N * 0.55 + rad * 0.45; Ns /= np.linalg.norm(Ns, axis=1, keepdims=True)
        Pw, Nw, U, F2 = unweld_box_uv(P, F, Ns, 1.3)
        hh = np.clip((Pw[:, 1] - 1.0) / height, 0, 1)
        C = np.ones((len(Pw), 4)); C[:, :3] = np.array([0.95, 1.0, 1.0]) * (0.55 + 0.5 * hh)[:, None] * (0.8 + 0.25 * np.clip((Pw[:, 1] - y0) / h, 0, 1))[:, None]
        solid.add(Pw, Nw, U, C, T['needles'], F2)
        # hanging boughs off the long points of the hem
        for k in range(0, S, 2):
            o = P[S + 1 + k]; d = np.array([o[0], 0, o[2]]); L = np.linalg.norm(d); d /= L
            base = np.array([d[0] * L * 0.45, o[1] + 0.35, d[2] * L * 0.45]); tip = o + d * 0.45 - np.array([0, 0.35, 0])
            side = np.cross(d, [0, 1, 0]); side /= np.linalg.norm(side)
            roll = r.uniform(0.5, 0.9); up = np.array([0, 1, 0]) * math.cos(roll) + np.cross(d, side) * 0 + side * math.sin(roll)
            w = np.linalg.norm(tip - base) * 0.42
            Pq = [base - side * w * 0.3, base + side * w * 0.3, tip + side * w, tip - side * w]
            nrm = d * 0.4 + np.array([0, 0.9, 0]); nrm /= np.linalg.norm(nrm)
            col = list(np.array([0.85, 0.95, 0.9]) * (0.6 + 0.5 * (y0 / height))) + [1.0]
            cards.add(Pq, [nrm] * 4, [(0.35, 0), (0.65, 0), (1, 1), (0, 1)], col, T['pine'], [(0, 1, 2), (0, 2, 3)])
    return solid, cards


# ---------------- bushes ----------------
def bush(seed, berries=False):
    r = np.random.default_rng(seed)
    spheres = [((r.normal() * 0.35, 0.45 + r.uniform(0, 0.25), r.normal() * 0.35), r.uniform(0.45, 0.72), 0.78) for _ in range(r.integers(3, 6))]
    solid, cards = Part(), Part()
    V, F = leaf_mass(spheres, seed, 0.12, 180)
    V, N = add_mass(solid, V, F, spheres, 'canopy', (0.88, 0.98, 0.84), -0.1, 1.3, seed + 1, 1.0)
    add_cards(cards, V, F, N, 20, 0.7, 'bushleaf', (0.95, 1.0, 0.92), -0.1, 1.3, seed + 2, 0.03)
    if berries:
        IV, IF = icosphere(0)
        for k in range(22):
            fi = r.integers(len(F)); w = r.dirichlet((1, 1, 1)); p = (V[F[fi]] * w[:, None]).sum(0); n = (N[F[fi]] * w[:, None]).sum(0); n /= np.linalg.norm(n)
            P = IV * 0.045 + p + n * 0.05
            solid.add(P, IV, np.zeros((len(IV), 2)), [0.62, 0.05, 0.1, 1.0], T['white'], IF)
    return solid, cards


VARIANTS = {
    'oak0': lambda: oak(11, 1.0, 1.0), 'oak1': lambda: oak(23, 1.15, 0.9, 0.08), 'oak2': lambda: oak(37, 0.85, 1.15, -0.06),
    'pine0': lambda: fir(41, 9.5), 'pine1': lambda: fir(53, 8.2, 0.9), 'pine2': lambda: fir(67, 10.6, 1.08),
    'dead0': lambda: oak(71, 1.05, 1.05, 0.05, dead=True),
    'bush0': lambda: bush(81), 'bush1': lambda: bush(83), 'berry0': lambda: bush(87, True),
}
KINDS = {'oak': ['oak0', 'oak1', 'oak2'], 'pine': ['pine0', 'pine1', 'pine2'], 'dead': ['dead0'], 'bush': ['bush0', 'bush1'], 'berry': ['berry0']}


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    os.makedirs(OUT, exist_ok=True)
    blob = bytearray(); toc = {}
    def put(arr):
        a = np.ascontiguousarray(arr); off = len(blob); blob.extend(a.tobytes())
        while len(blob) % 4: blob.append(0)
        return [off, int(a.size)]
    previews = {}
    for name, fn in VARIANTS.items():
        solid, cards = fn()
        entry = {}
        for pn, part in (('solid', solid), ('cards', cards)):
            A = part.arrays()
            if A is None:
                continue
            entry[pn] = {k: put(v.astype(np.uint32 if k == 'idx' else np.float32)) for k, v in A.items()}
            entry[pn]['count'] = int(len(A['pos']))
            previews.setdefault(name, []).append(A)
        toc[name] = entry
        tris = sum(len(A['idx']) for A in previews[name])
        ys = np.concatenate([A['pos'][:, 1] for A in previews[name]])
        log(name, 'tris', tris, 'height', round(float(ys.max()), 2))
    with open(OUT + 'trees.bin', 'wb') as f:
        f.write(bytes(blob))
    with open(OUT + 'trees.json', 'w') as f:
        json.dump({'variants': toc, 'kinds': KINDS, 'tiles': {k: T[k] for k in ('bark', 'canopy', 'needles', 'leaves', 'pine', 'bushleaf', 'white')}}, f)
    log('wrote', len(blob), 'bytes')
    np.savez('/tmp/trees_preview.npz', **{f'{n}_{i}_{k}': v for n, L in previews.items() for i, A in enumerate(L) for k, v in A.items()})


if __name__ == '__main__':
    main()
