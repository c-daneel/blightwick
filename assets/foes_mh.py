"""Blightwick's humanoid foes on the MakeHuman (CC0) body: goblin, dwarf, imp, demon, ogre (the troll uses the ogre).
Run after mh/mh_build.py (which fits a MakeHuman shape onto each foe's skeleton) and char_build_mh.py.

  body        the shared human topology, shaped per foe; the face is re-sculpted with smooth displacements
  accessories horns, ears, wings, tails, tusks, beard and helm: the 'add' parts of foes_build's sculpts, meshed apart
  texture     painted on the human reference pose (same UV layout as the people), so clothes land where they should
The skeleton keeps its blob-sculpted mesh from foes_build (cache/foe_skeleton.npz).
"""
import sys, os, json
import numpy as np
from scipy.spatial import cKDTree
sys.path.insert(0, os.path.dirname(__file__)); sys.path.insert(0, os.path.dirname(__file__) + '/mh')
import char_build as CB
import char_build_mh as CM        # sets up the eye/inner charts on CB
import foes_build as FB
import charsdf as C
from char_build import log, vertex_normals, vertex_ao, raster, dilate, decimate, to_blender, mesh_arrays, top4, BONES, BI, CHART_OF, REG, TS, CACHE, OUT
from mh_build import FOE_J
import bpy, cv2

SCALE = {'goblin': 0.68, 'dwarf': 0.8, 'imp': 0.58, 'demon': 1.45, 'ogre': 1.5}
SKIN = {'goblin': (1.3, 0.35), 'dwarf': (1.0, 0.0), 'imp': (1.2, 0.15), 'demon': (1.3, 0.2), 'ogre': (1.4, 0.45)}
EYES = {'goblin': 'slit', 'dwarf': 'round', 'imp': 'slit', 'demon': 'glow', 'ogre': 'small'}
ACC_TRIS = {'goblin': 900, 'dwarf': 2200, 'imp': 2400, 'demon': 3600, 'ogre': 300}
EYE = CM.EYE


def bump(Pr, c, r):
    d = (Pr - np.array(c, np.float32)) / np.array(r, np.float32)
    return np.exp(-np.sum(d * d, axis=1))


def face_sculpt(name, V, Pr, head, hs):
    """smooth displacements of the face, defined on the human reference head (Pr), scaled to this foe's head"""
    D = np.zeros_like(V); x = Pr[:, 0]
    def add(c, r, vec): D[:] += bump(Pr, c, r)[:, None] * np.array(vec, np.float32)
    def addx(c, r, kx, vec=(0, 0, 0)):
        w = bump(Pr, c, r); D[:, 0] += w * x * kx; D[:] += w[:, None] * np.array(vec, np.float32)
    if name == 'goblin':
        add((0, 1.712, 0.145), (0.014, 0.02, 0.03), (0, -0.016, 0.05))          # a long hooked nose
        add((0, 1.735, 0.135), (0.012, 0.02, 0.03), (0, 0, 0.016))
        add((0, 1.64, 0.125), (0.022, 0.018, 0.03), (0, -0.016, 0.016))         # pointed chin
        add((0, 1.777, 0.125), (0.05, 0.011, 0.03), (0, 0.002, 0.009))          # brow
        addx((0, 1.678, 0.13), (0.03, 0.012, 0.03), 0.6)                        # wide mouth
        for s in (1, -1): add((s * 0.05, 1.725, 0.095), (0.018, 0.016, 0.03), (s * 0.006, 0, 0.007))
    elif name == 'imp':
        add((0, 1.64, 0.125), (0.022, 0.018, 0.03), (0, -0.012, 0.01))
        add((0, 1.777, 0.125), (0.05, 0.011, 0.03), (0, 0, 0.01))
        add((0, 1.712, 0.145), (0.012, 0.014, 0.02), (0, 0.004, 0.008))
        for s in (1, -1): add((s * 0.05, 1.725, 0.095), (0.02, 0.016, 0.03), (s * 0.008, 0, 0.008))
    elif name == 'demon':
        add((0, 1.777, 0.122), (0.055, 0.012, 0.03), (0, 0.003, 0.014))          # heavy brow
        add((0, 1.64, 0.125), (0.026, 0.02, 0.03), (0, -0.01, 0.012))           # jutting chin
        for s in (1, -1): add((s * 0.05, 1.725, 0.09), (0.02, 0.018, 0.03), (s * 0.011, 0, 0.01))   # high cheekbones
        addx((0, 1.66, 0.09), (0.06, 0.03, 0.06), 0.18)                          # wide jaw
    elif name == 'ogre':
        addx((0, 1.645, 0.09), (0.075, 0.035, 0.07), 0.38, (0, -0.014, 0.024))  # great underslung jaw
        add((0, 1.778, 0.12), (0.06, 0.013, 0.035), (0, 0.004, 0.02))           # shelf brow
        addx((0, 1.708, 0.14), (0.022, 0.02, 0.025), 0.7, (0, 0, -0.01))        # flat wide nose
        add((0, 1.67, 0.135), (0.03, 0.012, 0.02), (0, -0.004, 0.006))          # thick lower lip
    elif name == 'dwarf':
        w = bump(Pr, (0, 1.712, 0.14), (0.016, 0.017, 0.025))                    # a bulbous nose
        D[:] += w[:, None] * np.stack([x * 0.7, (Pr[:, 1] - 1.712) * 0.5, np.full(len(x), 0.012)], 1)
        add((0, 1.777, 0.122), (0.05, 0.011, 0.03), (0, 0.002, 0.008))
    return V + D * head[:, None] * hs


def accessories(name, V, Fb, W, Pr):
    """the sculpt's attached parts (pinned ones, and head gear / hair on the head), as their own mesh"""
    _, sc, _, _ = FB.KINDS[name]()
    J0 = sc.J; nj = FOE_J[name]
    keep = []
    for i, (op, ch, k, reg, fn, pin, det) in enumerate(sc.ops):
        if op != 'add' or ch != 'core' or reg == REG['eyewhite']: continue
        if pin or reg in (REG['metal'], REG['brass'], REG['hair']): keep.append(i)
    if not keep: return None
    # where the old sculpt's head sat vs. where the new head sits (head gear rides along)
    hv = W[:, BI['head']] > 0.9
    new_c = V[hv].mean(0)
    old = np.load(CACHE + f'foe_{name}.npz'); oh = old['si'][:, 0] == BI['head']; old_c = old['pos'][oh].mean(0)
    dh = np.array([0, new_c[1] - old_c[1], new_c[2] - old_c[2]], np.float32)
    ops = [sc.ops[i] for i in keep]
    shift = [dh if (op[5] == 'head' or (op[5] is None)) else np.zeros(3, np.float32) for op in ops]
    sub = FB.Sculpt(J0); sub.ops = ops; sub.grp = {j: sc.grp[i] for j, i in enumerate(keep) if i in sc.grp}
    def sdf(P):
        d = np.full(len(P), 1e3, np.float32)
        for (op, ch, k, reg, fn, pin, det), sh in zip(ops, shift): d = C.smin(d, fn(P - sh).astype(np.float32), k)
        return d
    lo = V.min(0) - 0.5; hi = V.max(0) + 0.5
    if name == 'demon': lo = np.array([-1.0, 0.15, -0.85]); hi = np.array([1.0, 2.25, 0.3])
    v, f, _ = FB.grid_fast(sdf, lo, hi, 0.004 if name != 'demon' else 0.005)
    ob = to_blender('acc', v, f); decimate(ob, ACC_TRIS[name]); Va, Fa = mesh_arrays(ob)
    Va = CM.taubin_mesh(Va, Fa, 3)
    # owner part -> region, pin bone, chart group
    best = np.full(len(Va), 1e3, np.float32); idx = np.zeros(len(Va), np.int32)
    for j, ((op, ch, k, reg, fn, pin, det), sh) in enumerate(zip(ops, shift)):
        dv = fn(Va - sh); m = dv < best; best[m] = dv[m]; idx[m] = j
    # weights: the pinned bone, else the nearest body vertex's
    tree = cKDTree(V); _, nn = tree.query(Va)
    Wa = W[nn].copy()
    for j, op in enumerate(ops):
        m = idx == j
        if op[5]: Wa[m] = 0; Wa[m, BI[op[5]]] = 1
        elif m.any() and op[3] in (REG['metal'], REG['brass'], REG['hair']): Wa[m] = 0; Wa[m, BI['head']] = 1
    groups = np.array([sub.grp.get(j, 'acc') for j in range(len(ops))], dtype=object)[idx]
    return Va, Fa, Wa, groups, sub, shift


def paint_foe(name, P, Nn, chart):
    """texel painter on the human reference pose"""
    n = len(P); x, y, z = P[:, 0], P[:, 1], P[:, 2]; ax = np.abs(x)
    k, wart = SKIN[name]
    R = 0.5 + k * (0.05 * FB.noise3(P, 160) + 0.03 * FB.noise3(P, 420, 3)) - wart * 0.9 * np.clip(FB.noise3(P, 70, 9) - 0.55, 0, 1)
    G = np.full(n, REG['skin'], np.int32); B = np.full(n, 0.2, np.float32)
    if chart == 'inner': return np.full(n, 0.08, np.float32), G, np.full(n, 0.05, np.float32)
    if chart == 'eyes':
        style = EYES[name]
        G[:] = REG['eyewhite']; B[:] = 0.6; R[:] = 0.45
        ex = ax - EYE[0]; ey = y - (EYE[1] - 0.0006); ir = np.hypot(ex, ey)
        if style in ('slit', 'glow'):
            iris = ir < 0.0125; G[iris] = REG['iris']; R[iris] = (0.9 if style == 'glow' else 0.55) - ir[iris] * 12
            R[(np.abs(ex) < 0.0014) & (np.abs(ey) < 0.0085)] = 0.04
        elif style == 'small':
            iris = ir < 0.0045; G[iris] = REG['iris']; R[iris] = 0.3; R[ir < 0.002] = 0.05
        else:
            iris = ir < 0.0062; G[iris] = REG['iris']; R[iris] = 0.33 + ir[iris] * 22; R[ir < 0.0026] = 0.07
        return R, G, B
    if chart == 'head':
        sk = z > 0.06
        if name in ('dwarf',):
            bx = (ax - (EYE[0] + 0.004)) / 0.028; by = (y - (EYE[1] + 0.021) + 0.005 * bx ** 2) / 0.0075
            bro = sk & (bx ** 2 + by ** 2 < 1); G[bro] = REG['brow']; R[bro] = 0.45 + 0.08 * np.sin(x[bro] * 1500)
        R[sk] -= 0.07 * np.exp(-((np.hypot(ax[sk] - EYE[0], y[sk] - EYE[1]) - 0.016) / 0.008) ** 2)
        return R, G, B
    # clothing by region, on the human reference heights
    torso_leg = chart in ('torso', 'legL', 'legR'); arm = chart in ('armL', 'armR')
    if name == 'dwarf':
        Rh, Gh, Bh = paint_body_human(P, Nn, chart)
        cl = Gh != REG['skin']
        R[cl] = Rh[cl]; G[cl] = Gh[cl]; B[cl] = Bh[cl]
        belt = torso_leg & (np.abs(y - 1.0) < 0.022); G[belt] = REG['leather']; R[belt] = 0.48 + 0.05 * FB.noise3(P[belt], 90); B[belt] = 0.35
        return R, G, B
    lo, hi = {'goblin': (0.86, 1.03), 'imp': (0.88, 1.0), 'demon': (0.87, 1.01), 'ogre': (0.84, 1.02)}[name]
    cloth = torso_leg & (y > lo) & (y < hi)
    if name in ('goblin', 'ogre', 'demon'):   # a ragged hanging flap front and back
        flap = torso_leg & (y > lo - 0.16 - 0.03 * np.sin(x * 90)) & (y <= lo) & (ax < 0.085) & (np.abs(z) > 0.04)
        cloth |= flap
    G[cloth] = REG['legs']; B[cloth] = 0.05
    R[cloth] = 0.5 + 0.04 * np.sin(y[cloth] * 2600) * np.sin((x[cloth] + z[cloth]) * 2600) + 0.06 * FB.noise3(P[cloth], 50, 7) - 0.14 * np.clip(FB.noise3(P[cloth], 18, 2) - 0.4, 0, 1)
    if name in ('ogre', 'goblin'):
        belt = torso_leg & (np.abs(y - (hi - 0.012)) < 0.016); G[belt] = REG['leather']; R[belt] = 0.46 + 0.06 * FB.noise3(P[belt], 90); B[belt] = 0.35
    if name in ('goblin', 'ogre') and arm:
        wrap = (y > 0.955) & (y < 1.04); G[wrap] = REG['leather']; R[wrap] = 0.45 + 0.05 * np.sin(y[wrap] * 700) + 0.04 * FB.noise3(P[wrap], 90); B[wrap] = 0.3
    if name == 'demon':
        if chart in ('legL', 'legR'):
            fur = y < 0.47; G[fur] = REG['legs2']; R[fur] = 0.45 + 0.1 * np.sin(np.arctan2(z[fur], x[fur]) * 120 + y[fur] * 80) + 0.05 * FB.noise3(P[fur], 200)
            hoof = y < 0.075; G[hoof] = REG['feet']; R[hoof] = 0.4 + 0.04 * FB.noise3(P[hoof], 120); B[hoof] = 0.5
        if arm:
            claw = y < 0.84; G[claw] = REG['leather']; R[claw] = 0.35; B[claw] = 0.6
    return R, G, B


def paint_body_human(P, Nn, chart):
    return CB.paint_body(P, Nn, chart, np.zeros((len(P), 2), np.float32))


def build(name, base, foes, Fb, Wb, eye):
    J = dict(FOE_J[name]); J['hipY'] = J['thighY']
    V = foes[name].copy(); Pr = base
    head = np.clip((Wb[:, BI['head']] - 0.3) / 0.6, 0, 1) * (Pr[:, 1] > 1.6)
    hs = np.linalg.norm(V[eye][V[eye][:, 0] > 0].mean(0) - V[eye][V[eye][:, 0] < 0].mean(0)) / np.linalg.norm(Pr[eye][Pr[eye][:, 0] > 0].mean(0) - Pr[eye][Pr[eye][:, 0] < 0].mean(0))
    V = face_sculpt(name, V, Pr, head, hs)
    # body charts: identical to the people's (eyes and mouth insides on their own charts)
    dom = np.array([CHART_OF[BONES[i]] for i in Wb.argmax(1)])
    Tn = np.cross(Pr[Fb[:, 1]] - Pr[Fb[:, 0]], Pr[Fb[:, 2]] - Pr[Fb[:, 0]]); Tn /= np.linalg.norm(Tn, axis=1, keepdims=True) + 1e-12
    tri_ch = []
    for t, tri in enumerate(Fb):
        c = list(dom[tri]); ch = max(set(c), key=c.count); cen = Pr[tri].mean(0)
        if eye[tri].any(): ch = 'eyes'
        elif ch == 'head' and abs(cen[0]) < 0.036 and 1.665 < cen[1] < 1.715 and 0.08 < cen[2] < 0.124 and Tn[t, 2] < -0.05: ch = 'inner'
        tri_ch.append(ch)
    src, UV, F2 = CB.chart_split(Pr, Fb, tri_ch)
    tex = np.zeros((TS, TS, 4), np.uint8)
    Nr = vertex_normals(Pr, Fb)
    for ch in ('head', 'eyes', 'inner', 'torso', 'armL', 'armR', 'legL', 'legR'):
        sel = [t for t in range(len(F2)) if tri_ch[t] == ch]
        if sel: raster(tex, UV[F2[sel]], Pr[src][F2[sel]], Nr[src][F2[sel]], lambda p, n, u, ch=ch: paint_foe(name, p, n, ch))
    # accessories
    acc = accessories(name, V, Fb, Wb, Pr)
    posL = [V[src]]; uvL = [UV]; idxL = [F2]; srcL = [src]; WL = [Wb[src]]; nv = len(src)
    allV = [V]; allF = [Fb]
    if acc:
        Va, Fa, Wa, groups, sub, shift = acc
        gt = []
        for tri in Fa:
            g = list(groups[tri]); gt.append(max(set(g), key=g.count))
        FB.EXTRA = (0.0, 0.0, 0.5, 0.25)
        srcA, UVA, FA2 = FB.charts(Va, Fa, gt, J)
        UVA[:, 0] *= 0.5                     # foes_build lays its extra charts across the full width; ours get the left half
        NA = vertex_normals(Va, Fa)
        # paint the accessory texels with the foe painter's materials (owner part's region)
        sub2 = FB.Sculpt(sub.J); sub2.ops = [(op, ch, k, reg, (lambda P, fn=fn, sh=sh: fn(P - sh)), pin, det) for (op, ch, k, reg, fn, pin, det), sh in zip(sub.ops, shift)]
        sub2.eyes = []; sub2.skin, sub2.wart = SKIN[name]
        ta = FB.paint(sub2, Va[srcA], FA2, UVA, NA[srcA], FB.default_painter)
        r0 = int(TS * 0.75); c1 = TS // 2
        m = ta[r0:, :c1, 3] > 0
        tex[r0:, :c1][m] = ta[r0:, :c1][m]
        posL.append(Va[srcA]); uvL.append(UVA); idxL.append(FA2 + nv); srcL.append(srcA + len(V)); WL.append(Wa[srcA]); nv += len(srcA)
        allV.append(Va); allF.append(Fa + len(V))
    tex = dilate(tex)
    cv2.imwrite(OUT + f'foe_{name}.tmp.png', cv2.cvtColor(tex, cv2.COLOR_RGBA2BGRA)); os.replace(OUT + f'foe_{name}.tmp.png', OUT + f'foe_{name}.png')
    # AO and normals over body + parts together
    Vall = np.concatenate(allV); Fall = np.concatenate(allF); srcAll = np.concatenate(srcL)
    N = CM.smooth_normals(Vall, Fall)
    AO = vertex_ao(Vall, Fall, vertex_normals(Vall, Fall), rays=96)
    nbs = [set() for _ in range(len(Vall))]
    for a_, b_, c_ in Fall: nbs[a_] |= {b_, c_}; nbs[b_] |= {a_, c_}; nbs[c_] |= {a_, b_}
    nbs = [np.array(sorted(s)) for s in nbs]
    for _ in range(2): AO = np.array([AO[i] * 0.4 + AO[n].mean() * 0.6 if len(n) else AO[i] for i, n in enumerate(nbs)], np.float32)
    Wall = np.concatenate(WL); idx4, wt4, _ = top4(Wall)
    m = dict(pos=np.concatenate(posL), uv=np.concatenate(uvL), ao=AO[srcAll], index=np.concatenate(idxL), src=srcAll, si=idx4, sw=wt4, nrm=N[srcAll])
    log(name, 'verts', len(m['pos']), 'tris', len(m['index']), 'head scale', round(float(hs), 2))
    info = dict(scale=SCALE[name], height=J['headTop'], hipsY=J['hipsY'])
    return m, FB.bone_table(J), info


def main():
    names = sys.argv[1].split(',') if len(sys.argv) > 1 else list(SCALE)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    zb = np.load(CACHE + 'body_mh.npz'); zf = np.load(CACHE + 'body_mh_foes.npz')
    base, Fb, Wb, eye = zb['V0'], zf['F'], zf['W'], zf['eye']
    for n in names:
        m, bones, info = build(n, base, zf, Fb, Wb, eye)
        np.savez(CACHE + f'foemh_{n}.npz', **m, bones=json.dumps(bones), info=json.dumps(info))
    # pack: the MakeHuman foes, plus the skeleton from foes_build
    blob = bytearray(); toc = {}; bt = {}; inf = {}
    def put(arr, dt):
        nonlocal blob
        a = np.ascontiguousarray(arr, dtype=dt).ravel(); off = len(blob); blob += a.tobytes()
        while len(blob) % 4: blob += b'\0'
        return [off, a.size, np.dtype(dt).name]
    for n in list(SCALE) + ['skeleton']:
        p = CACHE + (f'foemh_{n}.npz' if n != 'skeleton' else 'foe_skeleton.npz')
        if not os.path.exists(p): continue
        z = np.load(p)
        e = {'count': len(z['pos']), 'pos': put(z['pos'], np.float32), 'uv': put(z['uv'], np.float32), 'ao': put(np.clip(z['ao'] * 255, 0, 255), np.uint8),
             'index': put(z['index'], np.uint16), 'src': put(z['src'], np.uint16), 'si': put(z['si'], np.uint8), 'sw': put(np.round(z['sw'] * 255), np.uint8)}
        if 'nrm' in z: e['nrm'] = put(z['nrm'], np.float32)
        toc[n] = e; bt[n] = json.loads(str(z['bones'])); inf[n] = json.loads(str(z['info']))
    FB.save_atomic(OUT + 'foes.bin', bytes(blob)); FB.save_atomic(OUT + 'foes.json', js={'meshes': toc, 'bones': bt, 'info': inf, 'regions': REG})
    log('wrote foes', list(toc), len(blob))


if __name__ == '__main__':
    main()
