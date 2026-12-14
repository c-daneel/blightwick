"""load the MakeHuman (CC0) base mesh and its macro targets"""
import numpy as np, os, gzip
MH = '/home/claude/ext/mh/makehuman/data/'
def load_obj(path=MH + '3dobjs/base.obj'):
    V = []; VT = []; groups = {}; g = None
    for line in open(path):
        if line.startswith('v '): V.append([float(x) for x in line.split()[1:4]])
        elif line.startswith('vt '): VT.append([float(x) for x in line.split()[1:3]])
        elif line.startswith('g '): g = line.split()[1]; groups.setdefault(g, [])
        elif line.startswith('f '):
            idx = [int(t.split('/')[0]) - 1 for t in line.split()[1:]]
            uv = [int(t.split('/')[1]) - 1 if '/' in t and t.split('/')[1] else -1 for t in line.split()[1:]]
            groups[g].append((idx, uv))
    return np.array(V, np.float32), np.array(VT, np.float32), groups
def load_target(name):
    p = MH + 'targets/' + name
    if not p.endswith('.target'): p += '.target'
    idx = []; d = []
    for line in open(p):
        if not line.strip() or line[0] == '#': continue
        t = line.split(); idx.append(int(t[0])); d.append([float(t[1]), float(t[2]), float(t[3])])
    return np.array(idx, np.int64), np.array(d, np.float32)
def apply(V, terms):
    """terms: list of (target name, weight)"""
    V = V.copy()
    for name, w in terms:
        if w == 0: continue
        i, d = load_target(name)
        if len(i): V[i] += d * w
    return V
def joint_centers(V, groups):
    out = {}
    for g, faces in groups.items():
        if g.startswith('joint-'):
            ids = sorted({i for f, _ in faces for i in f}); out[g[6:]] = V[ids].mean(0)
    return out
