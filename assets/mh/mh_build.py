"""Blightwick human body from the MakeHuman base mesh (CC0 1.0, makehumancommunity/makehuman).

  1. shape variants from MakeHuman's macro targets (male, female, slim, stout, old), metres, feet on the ground
  2. one decimated game mesh (~7k tris, symmetric), carried onto every variant through barycentric coordinates
  3. automatic (bone heat) weights for Blightwick's 15 bones placed on MakeHuman's own joints, in its A-pose
  4. arms and legs straightened to the game's rest pose (volume-preserving skinning)
  5. each variant fitted onto the game skeleton (shoulder 1.52, elbow 1.23, wrist 0.97, hip 0.91, knee 0.48 ...)
writes assets/cache/body_mh.npz: V0 (rest, base), variants {f, slim, stout, old} rest positions, F, W
"""
import sys, os, math
import numpy as np
import bpy
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
sys.path.insert(0, '/home/claude/assets'); sys.path.insert(0, '/home/claude/assets/mh')
import mhload as M
import charsdf as C
from char_build import BONES, BI, log, CACHE, activate

ETH = ['african', 'asian', 'caucasian']
TARGET_TRIS = 9000


def wsplit(v, lo, mid, hi):
    """MakeHuman's macro weighting of a 0..1 slider between three targets"""
    return {lo: max(0.0, 1 - 2 * v), mid: (2 * v if v < 0.5 else 2 - 2 * v), hi: max(0.0, 2 * v - 1)}


def variant_terms(g, young=1.0, muscle=0.5, weight=0.5):
    ages = {'young': young, 'old': 1 - young}
    terms = []
    for age, aw in ages.items():
        if aw <= 0: continue
        for e in ETH: terms.append((f'macrodetails/{e}-{g}-{age}', aw / 3))
        for mn, mw in wsplit(muscle, 'minmuscle', 'averagemuscle', 'maxmuscle').items():
            for wn, ww in wsplit(weight, 'minweight', 'averageweight', 'maxweight').items():
                if mw * ww > 0: terms.append((f'macrodetails/universal-{g}-{age}-{mn}-{wn}', aw * mw * ww))
    return terms


VARIANTS = {
    'base': variant_terms('male', 1.0, 0.62, 0.48),
    'f': variant_terms('female', 1.0, 0.5, 0.5),
    'slim': variant_terms('male', 1.0, 0.5, 0.18),
    'stout': variant_terms('male', 1.0, 0.6, 0.88),
    'old': variant_terms('male', 0.35, 0.42, 0.55),
}
KEEP = ('body', 'helper-l-eye', 'helper-r-eye')
# foes on the same body: MakeHuman shape + the foe's own skeleton (joint heights from foes_build), head scale, girths
FOE_J = {
    'goblin': dict(hipsY=0.74, spineY=0.83, chestY=1.02, neckY=1.27, headTop=1.64, headZ=0.04, sh=0.17, shoulderY=1.2, elbowY=0.94, wristY=0.68, handTip=0.55, thx=0.1, thighY=0.71, kneeY=0.39, ankleY=0.07),
    'dwarf': dict(hipsY=0.78, spineY=0.89, chestY=1.12, neckY=1.42, headTop=1.72, headZ=0.02, sh=0.25, shoulderY=1.34, elbowY=1.08, wristY=0.86, handTip=0.74, thx=0.12, thighY=0.74, kneeY=0.4, ankleY=0.07),
    'imp': dict(hipsY=0.78, spineY=0.88, chestY=1.08, neckY=1.32, headTop=1.7, headZ=0.03, sh=0.17, shoulderY=1.24, elbowY=0.99, wristY=0.74, handTip=0.61, thx=0.09, thighY=0.75, kneeY=0.42, ankleY=0.07),
    'demon': dict(hipsY=0.98, spineY=1.1, chestY=1.36, neckY=1.64, headTop=1.94, headZ=0.03, sh=0.27, shoulderY=1.58, elbowY=1.26, wristY=0.96, handTip=0.82, thx=0.13, thighY=0.94, kneeY=0.52, ankleY=0.1),
    'ogre': dict(hipsY=0.82, spineY=0.95, chestY=1.22, neckY=1.54, headTop=1.84, headZ=0.07, sh=0.28, shoulderY=1.46, elbowY=1.12, wristY=0.8, handTip=0.65, thx=0.15, thighY=0.78, kneeY=0.42, ankleY=0.07),
}
FOE_FIT = {   # torso width, torso depth, arm girth, leg girth, hand size
    'goblin': (0.95, 0.95, 0.85, 0.85, 1.15), 'dwarf': (1.2, 1.12, 1.15, 1.2, 1.15), 'imp': (0.85, 0.85, 0.8, 0.8, 1.1),
    'demon': (1.0, 1.05, 1.15, 1.12, 1.2), 'ogre': (1.3, 1.18, 1.25, 1.25, 1.3)}
FOE_TERMS = {
    'goblin': variant_terms('male', 0.55, 0.12, 0.12), 'dwarf': variant_terms('male', 0.8, 0.85, 0.68), 'imp': variant_terms('male', 1.0, 0.3, 0.1),
    'demon': variant_terms('male', 1.0, 1.0, 0.25), 'ogre': variant_terms('male', 0.7, 0.85, 1.0)}
VARIANTS.update({'foe_' + k: v for k, v in FOE_TERMS.items()})


def mh_variant(V, G, terms):
    P = M.apply(V, terms) * 0.1
    body = sorted({i for f, _ in G['body'] for i in f})
    P[:, 1] -= P[body, 1].min(); P[:, 2] -= 0.02
    J = {k: v for k, v in M.joint_centers(P, G).items()}
    # crown and middle fingertips, read off the mesh
    J['crown'] = np.array([0, P[body, 1].max(), 0], np.float32)
    for s, L in ((1, 'l'), (-1, 'r')):
        hand = [i for i in body if s * P[i, 0] > 0 and np.linalg.norm(P[i] - J[L + '-hand']) < 0.25 and P[i, 1] < J[L + '-hand'][1] + 0.02]
        d = np.linalg.norm(P[hand] - J[L + '-hand'], axis=1); J[L + '-tip'] = P[hand][np.argmax(d)]
    return P, J


def bone_heads(J):
    """our 15 bones on MakeHuman's joints (A-pose): {name: (head, tail)}"""
    B = {'root': (np.array([0, 0, 0]), np.array([0, 0.1, 0])),
         'hips': (J['pelvis'], J['spine-3']), 'spine': (J['spine-3'], J['spine-1']), 'chest': (J['spine-1'], J['neck']),
         'head': (J['neck'], J['crown'] * [0, 1, 0] + J['neck'] * [1, 0, 1])}
    for L, l in (('l', 'l'), ('r', 'r')):
        B[l + 'UA'] = (J[L + '-shoulder'], J[L + '-elbow']); B[l + 'FA'] = (J[L + '-elbow'], J[L + '-hand']); B[l + 'Hand'] = (J[L + '-hand'], J[L + '-tip'])
        B[l + 'Th'] = (J[L + '-upper-leg'], J[L + '-knee']); B[l + 'Sh'] = (J[L + '-knee'], J[L + '-ankle'])
    return B


PAR = {'hips': 'root', 'spine': 'hips', 'chest': 'spine', 'head': 'chest', 'lUA': 'chest', 'rUA': 'chest', 'lFA': 'lUA', 'rFA': 'rUA', 'lHand': 'lFA', 'rHand': 'rFA', 'lTh': 'hips', 'rTh': 'hips', 'lSh': 'lTh', 'rSh': 'rTh'}
gB = lambda p: Vector((float(p[0]), float(-p[2]), float(p[1])))          # game -> Blender (z up)
gG = lambda v: (v[0], v[2], -v[1])


def make_mesh(name, P, F):
    me = bpy.data.meshes.new(name); me.from_pydata([gB(p) for p in P], [], [list(map(int, f)) for f in F]); me.update()
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob); return ob


def make_armature(Bh, K=1.0):
    arm = bpy.data.armatures.new('rig'); ao = bpy.data.objects.new('rig', arm); bpy.context.scene.collection.objects.link(ao)
    activate(ao); bpy.ops.object.mode_set(mode='EDIT')
    for n in BONES:
        h, t = Bh[n]; eb = arm.edit_bones.new(n); eb.head = gB(h) * K; eb.tail = gB(t) * K
    for n, p in PAR.items(): arm.edit_bones[n].parent = arm.edit_bones[p]
    bpy.ops.object.mode_set(mode='OBJECT')
    return ao


def set_armature(ao, Bh):
    activate(ao); bpy.ops.object.mode_set(mode='EDIT')
    for n in BONES:
        h, t = Bh[n]; eb = ao.data.edit_bones[n]; eb.head = gB(h); eb.tail = gB(t)
    bpy.ops.object.mode_set(mode='OBJECT')


def straighten(ao):
    """pose limb bones to hang straight down (Blender -Z), parents first"""
    activate(ao); bpy.ops.object.mode_set(mode='POSE')
    for pb in ao.pose.bones: pb.rotation_mode = 'QUATERNION'; pb.rotation_quaternion = (1, 0, 0, 0)
    bpy.context.view_layer.update()
    for n in ('lUA', 'rUA', 'lFA', 'rFA', 'lHand', 'rHand', 'lTh', 'rTh', 'lSh', 'rSh'):
        pb = ao.pose.bones[n]
        Mx = pb.matrix.copy(); cur = (Mx.to_3x3() @ Vector((0, 1, 0))).normalized()
        q = cur.rotation_difference(Vector((0, 0, -1)))
        R = q.to_matrix().to_4x4(); hd = Mx.translation.copy()
        pb.matrix = Matrix.Translation(hd) @ R @ Matrix.Translation(-hd) @ Mx
        bpy.context.view_layer.update()
    bpy.ops.object.mode_set(mode='OBJECT')


def evaluated(ob):
    dg = bpy.context.evaluated_depsgraph_get(); ev = ob.evaluated_get(dg)
    return np.array([gG(v.co) for v in ev.data.vertices], np.float32)


def posed_joints(ao):
    out = {}
    for pb in ao.pose.bones: out[pb.name] = (np.array(gG(pb.head), np.float32), np.array(gG(pb.tail), np.float32))
    return out


def plerp(y, src, dst):
    """piecewise-linear map of y through matching landmark lists (extrapolates with the end slopes)"""
    src = np.asarray(src, np.float64); dst = np.asarray(dst, np.float64); o = np.argsort(src); src, dst = src[o], dst[o]
    out = np.interp(y, src, dst)
    lo = y < src[0]; hi = y > src[-1]
    out[lo] = dst[0] + (y[lo] - src[0]) * ((dst[1] - dst[0]) / (src[1] - src[0]))
    out[hi] = dst[-1] + (y[hi] - src[-1]) * ((dst[-1] - dst[-2]) / (src[-1] - src[-2]))
    return out


def fit_to_rig(P, W, PJ, p):
    """move the straightened MakeHuman body onto the game skeleton, chain by chain, blended by skin weight"""
    J = C.joints(p); sh, thx = J['sh'], J['thx']
    out = np.zeros_like(P); tot = np.zeros(len(P))
    # core: pelvis -> hips joint, neck -> head joint, crown stays the crown height of the old figure
    cw = W[:, [BI[b] for b in ('root', 'hips', 'spine', 'chest', 'head')]].sum(1)
    pel, nk, cr = PJ['hips'][0][1], PJ['head'][0][1], PJ['head'][1][1]
    sho = (PJ['lUA'][0][1] + PJ['rUA'][0][1]) / 2
    # the shoulder line meets the arm joints (1.52); the neck shortens a little, the head keeps its size
    q = P.copy(); q[:, 1] = plerp(P[:, 1], [pel, sho, nk, cr], [0.95, 1.52, 1.615, 1.615 + (cr - nk)])
    out += q * cw[:, None]; tot += cw
    for s, l in ((1, 'l'), (-1, 'r')):
        aw = W[:, [BI[l + b] for b in ('UA', 'FA', 'Hand')]].sum(1)
        S, E, Wr = PJ[l + 'UA'][0], PJ[l + 'FA'][0], PJ[l + 'Hand'][0]
        q = P.copy(); q[:, 1] = plerp(P[:, 1], [S[1], E[1], Wr[1]], [1.52, 1.23, 0.97]); q[:, 1] = np.where(P[:, 1] < Wr[1], P[:, 1] - Wr[1] + 0.97, q[:, 1])
        q[:, 0] += s * sh - S[0]; q[:, 2] -= S[2]
        out += q * aw[:, None]; tot += aw
        lw = W[:, [BI[l + b] for b in ('Th', 'Sh')]].sum(1)
        H, K, A = PJ[l + 'Th'][0], PJ[l + 'Sh'][0], PJ[l + 'Sh'][1]
        q = P.copy(); q[:, 1] = plerp(P[:, 1], [H[1], K[1], A[1]], [0.91, 0.48, 0.085]); q[:, 1] = np.where(P[:, 1] < A[1], P[:, 1] * (0.085 / A[1]), q[:, 1])
        q[:, 0] += s * thx - H[0]; q[:, 2] -= H[2] - 0.0
        out += q * lw[:, None]; tot += lw
    return out / np.maximum(tot, 1e-6)[:, None]


def fit_uniform(P, PJ, crown):
    """the female keeps MakeHuman's own proportions: one uniform scale to the shared crown height,
    feet on the ground, hips at z = 0. Returns the mesh and her joints (for the game skeleton)."""
    hz = float(PJ['hips'][0][2]); y0 = float(P[:, 1].min())
    s = crown / (float(P[:, 1].max()) - y0)
    off = np.array([0.0, -y0, -hz])
    q = (P + off) * s
    J = {n: ((h + off) * s).astype(float).tolist() for n, (h, t) in PJ.items()}
    J['lAnkle'] = ((PJ['lSh'][1] + off) * s).astype(float).tolist()
    J['headTop'] = ((PJ['head'][1] + off) * s).astype(float).tolist()
    log('female scale', round(s, 4), {k: [round(v, 3) for v in J[k]] for k in ('hips', 'spine', 'chest', 'head', 'lUA', 'lFA', 'lHand', 'lTh', 'lSh', 'lAnkle')})
    return q, J


def fit_to_foe(P, W, PJ, J, fit):
    """like fit_to_rig, onto a foe skeleton: the head scales uniformly to fill neck..headTop, the torso and limbs take girths"""
    tw, td, ga, gl, hz = fit
    out = np.zeros_like(P); tot = np.zeros(len(P))
    cw = W[:, [BI[b] for b in ('root', 'hips', 'spine', 'chest', 'head')]].sum(1)
    pel, nk, cr = PJ['hips'][0][1], PJ['head'][0][1], PJ['head'][1][1]
    sho = (PJ['lUA'][0][1] + PJ['rUA'][0][1]) / 2; nkz = PJ['head'][0][2]
    sho0 = (PJ['lUA'][0][1] + PJ['rUA'][0][1]) / 2
    nkT = max(J['neckY'] + 0.012, J['shoulderY'] + 0.85 * (nk - sho0)); hs = (J['headTop'] - nkT) / (cr - nk)
    q = P.copy(); q[:, 1] = plerp(P[:, 1], [pel, sho, nk], [J['hipsY'], J['shoulderY'], nkT])
    # the torso widens with height, up to exactly the shoulder joints, so the trapezius slopes into the arms
    sx = J['sh'] / ((abs(PJ['lUA'][0][0]) + abs(PJ['rUA'][0][0])) / 2)
    t = np.clip((P[:, 1] - pel) / (sho - pel), 0, 1); t = t * t * (3 - 2 * t)
    u = np.clip((P[:, 1] - (sho - 0.02)) / (nk - sho + 0.02), 0, 1); u = u * u * (3 - 2 * u)     # back to a neck between shoulders and head
    nf = 1.0 + 0.35 * (sx - 1.0)
    f = (tw + (sx - tw) * t) * (1 - u) + nf * u
    q[:, 0] *= f; q[:, 2] = nkz + (P[:, 2] - nkz) * (td * (1 - u) + (0.5 + 0.5 * nf) * u)
    hq = np.stack([P[:, 0] * hs, nkT + (P[:, 1] - nk) * hs, J.get('headZ', 0.0) + (P[:, 2] - nkz) * hs], 1)
    wh = np.clip((P[:, 1] - (nk - 0.015)) / 0.05, 0, 1); wh = wh * wh * (3 - 2 * wh)
    q = q * (1 - wh[:, None]) + hq * wh[:, None]
    out += q * cw[:, None]; tot += cw
    for s, l in ((1, 'l'), (-1, 'r')):
        aw = W[:, [BI[l + b] for b in ('UA', 'FA', 'Hand')]].sum(1)
        S, E, Wr = PJ[l + 'UA'][0], PJ[l + 'FA'][0], PJ[l + 'Hand'][0]
        q = P.copy(); q[:, 1] = plerp(P[:, 1], [S[1], E[1], Wr[1]], [J['shoulderY'], J['elbowY'], J['wristY']])
        q[:, 1] = np.where(P[:, 1] < Wr[1], J['wristY'] + (P[:, 1] - Wr[1]) * hz, q[:, 1])
        g = np.where(P[:, 1] < Wr[1], hz, ga)
        q[:, 0] = s * J['sh'] + (P[:, 0] - S[0]) * g; q[:, 2] = (P[:, 2] - S[2]) * g
        out += q * aw[:, None]; tot += aw
        lw = W[:, [BI[l + b] for b in ('Th', 'Sh')]].sum(1)
        H, K, A = PJ[l + 'Th'][0], PJ[l + 'Sh'][0], PJ[l + 'Sh'][1]
        q = P.copy(); q[:, 1] = plerp(P[:, 1], [H[1], K[1], A[1]], [J['thighY'], J['kneeY'], J['ankleY'] + 0.015])
        fy = (J['ankleY'] + 0.015) / A[1]
        q[:, 1] = np.where(P[:, 1] < A[1], P[:, 1] * fy, q[:, 1])
        q[:, 0] = s * J['thx'] + (P[:, 0] - H[0]) * gl; q[:, 2] = (P[:, 2] - H[2]) * gl
        out += q * lw[:, None]; tot += lw
    return out / np.maximum(tot, 1e-6)[:, None]


def main():
    V, VT, G = M.load_obj()
    keepF = [f for g in KEEP for f, _ in G[g]]
    used = sorted({i for f in keepF for i in f}); remap = {o: n for n, o in enumerate(used)}
    Fk = [[remap[i] for i in f] for f in keepF]
    eye_set = {remap[i] for g in ('helper-l-eye', 'helper-r-eye') for f, _ in G[g] for i in f}
    shapes = {}; joints = {}
    for k, terms in VARIANTS.items():
        P, J = mh_variant(V, G, terms); shapes[k] = P[used]; joints[k] = J
        log('variant', k, 'height', round(float(P[used, 1].max()), 3))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    # ---- decimate the base once
    ob = make_mesh('body', shapes['base'], Fk)
    tri = []
    for f in Fk: tri += [[f[0], f[k], f[k + 1]] for k in range(1, len(f) - 1)]
    tri = np.array(tri)
    activate(ob)
    mod = ob.modifiers.new('dec', 'DECIMATE'); mod.decimate_type = 'COLLAPSE'; mod.use_symmetry = True; mod.symmetry_axis = 'X'
    mod.ratio = TARGET_TRIS / len(tri)
    bpy.ops.object.modifier_apply(modifier='dec')
    me = ob.data
    Pd = np.array([gG(v.co) for v in me.vertices], np.float32)
    Fd = []
    for pl in me.polygons:
        vs = list(pl.vertices); Fd += [[vs[0], vs[k], vs[k + 1]] for k in range(1, len(vs) - 1)]
    Fd = np.array(Fd, np.int64)
    log('decimated', len(Pd), 'verts', len(Fd), 'tris')
    # ---- carry the decimated verts onto every variant: closest point on the base surface, same barycentrics
    base = shapes['base']
    bvh = BVHTree.FromPolygons([gB(p) for p in base], tri.tolist())
    bary = np.zeros((len(Pd), 3), np.float32); tid = np.zeros(len(Pd), np.int64); off = np.zeros((len(Pd), 3), np.float32)
    me.calc_normals_split() if hasattr(me, 'calc_normals_split') else None
    Nd = np.array([gG(v.normal) for v in me.vertices], np.float32)
    for i, p in enumerate(Pd):
        # nearest point on the base surface facing the same way (keeps armpit verts off the wrong limb)
        hits = bvh.find_nearest_range(gB(p), 0.03)
        hits = [h for h in hits if Vector(gB(Nd[i])).dot(h[1]) > 0.2] or [bvh.find_nearest(gB(p))]
        loc, nrm, fi, dist = min(hits, key=lambda h: h[3])
        a, b, c = base[tri[fi]]; q = np.array(gG(loc), np.float32)
        v0, v1, v2 = b - a, c - a, q - a
        d00, d01, d11, d20, d21 = v0 @ v0, v0 @ v1, v1 @ v1, v2 @ v0, v2 @ v1
        den = d00 * d11 - d01 * d01 + 1e-12; bv = (d11 * d20 - d01 * d21) / den; bw = (d00 * d21 - d01 * d20) / den
        bary[i] = (1 - bv - bw, bv, bw); tid[i] = fi; off[i] = p - q
    dshape = {k: np.einsum('ij,ijk->ik', bary, S[tri[tid]]) + off for k, S in shapes.items()}
    # a vert that landed on the wrong surface moves unlike its neighbours: give it their displacement
    nb = [set() for _ in range(len(Pd))]
    for a_, b_, c_ in Fd: nb[a_] |= {b_, c_}; nb[b_] |= {a_, c_}; nb[c_] |= {a_, b_}
    nb = [np.array(sorted(x)) for x in nb]
    for k in dshape:
        if k == 'base': continue
        D = dshape[k] - Pd; fixed = 0
        for _ in range(4):
            avg = np.array([np.median(D[n], 0) for n in nb]); err = np.linalg.norm(D - avg, axis=1)
            spread = np.array([np.linalg.norm(D[n] - np.median(D[n], 0), axis=1).max() for n in nb])
            bad = err > np.maximum(0.008, 2.5 * spread); fixed += int(bad.sum()); D[bad] = avg[bad]
        dshape[k] = Pd + D; log('variant', k, 'outlier verts fixed', fixed)
    dshape['base'] = Pd.copy()
    from scipy.spatial import cKDTree
    _, near = cKDTree(base).query(Pd)
    is_eye = np.array([int(k) in eye_set for k in near], bool)
    log('eyes', int(is_eye.sum()))
    # ---- weights: bone heat on the base, in MakeHuman's A-pose, at 10x scale (heat solver precision)
    Bh = bone_heads(joints['base'])
    for v in me.vertices: v.co *= 10
    ao = make_armature(Bh, 10.0)
    for o in bpy.context.scene.objects: o.select_set(False)
    ob.select_set(True); ao.select_set(True); bpy.context.view_layer.objects.active = ao
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    for v in me.vertices: v.co /= 10
    nv = len(me.vertices); W = np.zeros((nv, len(BONES)), np.float32)
    gi = {g.index: BI[g.name] for g in ob.vertex_groups}
    for v in me.vertices:
        for g in v.groups: W[v.index, gi[g.group]] = g.weight
    W[is_eye] = 0; W[is_eye, BI['head']] = 1
    bad = W.sum(1) < 1e-4
    log('weights; unweighted', int(bad.sum()))
    if bad.any():   # nearest bone segment
        segs = [(BI[n], np.array(h), np.array(t)) for n, (h, t) in Bh.items() if n != 'root']
        for i in np.where(bad)[0]:
            p = Pd[i]
            best = min(segs, key=lambda s: np.linalg.norm(p - (s[1] + np.clip((p - s[1]) @ (s[2] - s[1]) / ((s[2] - s[1]) @ (s[2] - s[1])), 0, 1) * (s[2] - s[1]))))
            W[i, best[0]] = 1
    W /= W.sum(1, keepdims=True)
    # rewrite the groups with the cleaned weights, unscale the armature
    for g in list(ob.vertex_groups): ob.vertex_groups.remove(g)
    vg = {n: ob.vertex_groups.new(name=n) for n in BONES}
    for i in range(nv):
        for b in np.nonzero(W[i] > 1e-4)[0]: vg[BONES[b]].add([i], float(W[i, b]), 'REPLACE')
    ao.scale = (0.1, 0.1, 0.1); activate(ao); bpy.ops.object.transform_apply(scale=True)
    ob.parent = None; ob.matrix_world = Matrix.Identity(4)
    am = ob.modifiers.get('Armature') or ob.modifiers.new('Armature', 'ARMATURE'); am.object = ao; am.use_deform_preserve_volume = True
    cs = ob.modifiers.new('cs', 'CORRECTIVE_SMOOTH'); cs.iterations = 24; cs.smooth_type = 'LENGTH_WEIGHTED'; cs.rest_source = 'ORCO'; cs.factor = 0.6
    # ---- each variant: straighten, then fit onto the game skeleton
    rest = {}
    for k in VARIANTS:
        for i, v in enumerate(me.vertices): v.co = gB(dshape[k][i])
        me.update()
        set_armature(ao, bone_heads(joints[k]))
        straighten(ao)
        Pr = evaluated(ob); PJ = posed_joints(ao)
        if k.startswith('foe_'): rest[k] = fit_to_foe(Pr, W, PJ, FOE_J[k[4:]], FOE_FIT[k[4:]])
        else:
            prm = dict(sex='f' if k == 'f' else 'm', build={'slim': 'slim', 'stout': 'stout'}.get(k, 'avg'))
            if k == 'f':
                rest[k], JF = fit_uniform(Pr, PJ, float(rest['base'][:, 1].max() - rest['base'][:, 1].min()))
            else:
                rest[k] = fit_to_rig(Pr, W, PJ, prm)
                if k == 'base': log('male joints', {n: [round(float(v), 3) for v in PJ[n][0]] for n in ('hips', 'spine', 'chest', 'head', 'lUA', 'lFA', 'lHand', 'lTh', 'lSh')})
        log('rest', k, 'y', round(float(rest[k][:, 1].min()), 3), round(float(rest[k][:, 1].max()), 3))
    np.savez(CACHE + 'body_mh_foes.npz', F=Fd, W=W, eye=is_eye, **{k[4:]: v for k, v in rest.items() if k.startswith('foe_')})
    import json as _json
    np.savez(CACHE + 'body_mh.npz', V0=rest['base'], Vf=rest['f'], Vslim=rest['slim'], Vstout=rest['stout'], Vold=rest['old'], F=Fd, W=W, eye=is_eye, JF=np.array(_json.dumps(JF)))
    log('saved', CACHE + 'body_mh.npz')


if __name__ == '__main__':
    main()
