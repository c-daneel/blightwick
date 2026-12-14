"""Signed-distance sculpt of the Blightwick body, hair and beards.
Coordinates are the game's: metres, y up, the figure faces +z, its left hand is +x.
Rest pose = arms hanging; meshing happens in an A-pose (arms and legs rotated out about their joints)."""
import numpy as np

ARM_A = np.radians(50.0)   # rest -> A-pose rotation of the arms about z
LEG_A = np.radians(9.0)


def nlen(v):
    return np.sqrt(np.sum(v * v, axis=-1))


def smin(a, b, k):
    if k <= 0: return np.minimum(a, b)
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b * (1 - h) + a * h - k * h * (1 - h)


def smax(a, b, k):
    return -smin(-a, -b, k)


def sd_sphere(P, c, r):
    return nlen(P - np.asarray(c, np.float32)) - r


def sd_ellipsoid(P, c, r):
    r = np.asarray(r, np.float32); q = (P - np.asarray(c, np.float32)) / r
    k0 = nlen(q); k1 = nlen(q / r)
    return k0 * (k0 - 1.0) / np.maximum(k1, 1e-9)


def sd_round_cone(P, a, b, r1, r2):
    a = np.asarray(a, np.float32); b = np.asarray(b, np.float32)
    ba = b - a; l2 = float(ba @ ba); rr = r1 - r2; a2 = l2 - rr * rr; il2 = 1.0 / l2
    pa = P - a; y = pa @ ba; z = y - l2
    x = pa * l2 - y[:, None] * ba; x2 = np.sum(x * x, axis=-1)
    y2 = y * y * l2; z2 = z * z * l2
    k = np.sign(rr) * rr * rr * x2
    return np.where(np.sign(z) * a2 * z2 > k, np.sqrt(x2 + z2) * il2 - r2,
                    np.where(np.sign(y) * a2 * y2 < k, np.sqrt(x2 + y2) * il2 - r1,
                             (np.sqrt(np.maximum(x2 * a2 * il2, 0)) + y * rr) * il2 - r1))


def sd_round_box(P, c, half, r):
    q = np.abs(P - np.asarray(c, np.float32)) - (np.asarray(half, np.float32) - r)
    return nlen(np.maximum(q, 0)) + np.minimum(np.max(q, axis=-1), 0) - r


def joints(p):
    """bone joints in the rest pose for a parameter set"""
    f = p['sex'] == 'f'
    sh = 0.19 if f else 0.21; thx = 0.105 if f else 0.10
    return dict(sh=sh, thx=thx, shoulderY=1.52, elbowY=1.23, wristY=0.97, hipY=0.91, kneeY=0.48)


def chain_xform(P, chain, J, toRest=True):
    """move A-pose points into the rest-pose frame of a limb chain (or back)"""
    if chain == 'core': return P
    side = 1.0 if chain.endswith('L') else -1.0
    if chain.startswith('arm'): piv = np.array([side * J['sh'], J['shoulderY'], 0], np.float32); ang = side * ARM_A
    else: piv = np.array([side * J['thx'], J['hipY'], 0], np.float32); ang = side * LEG_A
    if toRest: ang = -ang
    c, s = np.cos(ang), np.sin(ang)
    d = P - piv
    return np.stack([d[:, 0] * c - d[:, 1] * s, d[:, 0] * s + d[:, 1] * c, d[:, 2]], 1) + piv


def body_ops(p):
    """list of (op, chain, k, fn) for the whole figure; fn(P) is a distance in the rest frame"""
    f = p['sex'] == 'f'; b = p['build']; old = p.get('age') == 'old'
    bw = {'slim': 0.92, 'avg': 1.0, 'stout': 1.13}[b]
    lw = {'slim': 0.9, 'avg': 1.0, 'stout': 1.1}[b] * (0.9 if old else 1)
    af = 0.88 if f else 1.0; hf = 0.9 if f else 1.0
    J = joints(p); sh, thx = J['sh'], J['thx']; ax = sh + 0.018
    ops = []
    A = lambda chain, k, fn: ops.append(('add', chain, k, fn))
    Sb = lambda chain, k, fn: ops.append(('sub', chain, k, fn))
    # ---- torso ----
    A('core', 0, lambda P: sd_ellipsoid(P, (0, 0.955, -0.005), (0.165 * bw * (1.08 if f else 1), 0.11, 0.115 * (1.05 if b == 'stout' else 1))))
    for s in (1, -1):
        A('core', 0.05, lambda P, s=s: sd_sphere(P, (s * 0.068, 0.905, -0.052), 0.083 * (1.1 if f else 1) * (1.05 if b == 'stout' else 1)))
    A('core', 0.08, lambda P: sd_ellipsoid(P, (0, 1.15, 0.0), (0.14 * bw * (0.84 if f else 1), 0.13, 0.1 * bw)))
    if b == 'stout': A('core', 0.08, lambda P: sd_sphere(P, (0, 1.12, 0.06), 0.11))
    elif not f: A('core', 0.08, lambda P: sd_sphere(P, (0, 1.1, 0.035), 0.08 * (0.85 if b == 'slim' else 1)))
    A('core', 0.08, lambda P: sd_ellipsoid(P, (0, 1.385, -0.005), (0.165 * bw * (0.9 if f else 1), 0.165, 0.112 * bw * (0.94 if f else 1))))
    for s in (1, -1):
        if f: A('core', 0.03, lambda P, s=s: sd_sphere(P, (s * 0.064, 1.362, 0.072 * (1.04 if b == 'stout' else 1)), 0.058 * (1.08 if b == 'stout' else 1)))
        else: A('core', 0.04, lambda P, s=s: sd_ellipsoid(P, (s * 0.065, 1.405 - (0.02 if old else 0), 0.057 * bw), (0.072, 0.05 * (0.9 if old else 1), 0.05 * (0.85 if old else 1))))
    A('core', 0.06, lambda P: sd_round_cone(P, (-(sh - 0.035), 1.5 + (0.01 if old else 0), -0.015 - (0.02 if old else 0)), ((sh - 0.035), 1.5 + (0.01 if old else 0), -0.015 - (0.02 if old else 0)), 0.06 * bw, 0.06 * bw))
    if old: A('core', 0.05, lambda P: sd_sphere(P, (0, 1.52, -0.06), 0.07))
    for s in (1, -1):
        A('core', 0.04, lambda P, s=s: sd_round_cone(P, (0, 1.57, -0.025), (s * (sh - 0.065), 1.515, -0.02), 0.05 * (0.9 if f else 1), 0.042))
    A('core', 0.03, lambda P: sd_round_cone(P, (0, 1.5, -0.01), (0, 1.69, 0.0), 0.061 * (0.84 if f else 1) * bw, 0.05 * (0.9 if f else 1)))
    # ---- head ----
    A('core', 0.03, lambda P: sd_ellipsoid(P, (0, 1.758, -0.006), (0.087, 0.102, 0.104)))
    A('core', 0.035, lambda P: sd_ellipsoid(P, (0, 1.692, 0.03), (0.066 * (0.93 if f else 1), 0.072, 0.07)))
    A('core', 0.025, lambda P: sd_sphere(P, (0, 1.634, 0.066), 0.024 if f else 0.028))
    for s in (1, -1):
        A('core', 0.02, lambda P, s=s: sd_sphere(P, (s * 0.046, 1.724 + (0.006 if old else 0), 0.067 - (0.006 if old else 0)), 0.027 * (0.85 if old else 1)))
        if old: A('core', 0.02, lambda P, s=s: sd_sphere(P, (s * 0.05, 1.655, 0.045), 0.026))
    nk = 1.12 if old else 1.0
    A('core', 0.012, lambda P: sd_round_cone(P, (0, 1.758, 0.098), (0, 1.716 - (0.004 if old else 0), 0.121 * (1.03 if old else 1)), 0.009, (0.0125 if f else 0.014) * nk))
    A('core', 0.01, lambda P: sd_sphere(P, (0, 1.711, 0.111), 0.014 if f else 0.016))
    A('core', 0.014, lambda P: sd_round_cone(P, (-0.046, 1.778, 0.088), (0.046, 1.778, 0.088), 0.01 if f else 0.0135, 0.01 if f else 0.0135))
    for s in (1, -1):
        Sb('core', 0.01, lambda P, s=s: sd_sphere(P, (s * 0.034, 1.757, 0.106), 0.017))
    for s in (1, -1):
        A('core', 0.004, lambda P, s=s: sd_sphere(P, (s * 0.034, 1.756, 0.087), 0.0145))
    A('core', 0.008, lambda P: sd_ellipsoid(P, (0, 1.673, 0.093), (0.024, 0.0115 if f else 0.0095, 0.012)))
    for s in (1, -1):
        A('core', 0.008, lambda P, s=s: sd_ellipsoid(P, (s * 0.089, 1.737 - (0.004 if old else 0), -0.006), (0.013, 0.03 * (1.15 if old else 1), 0.02 * (1.1 if old else 1))))
    # ---- arms ----
    for s, ch in ((1, 'armL'), (-1, 'armR')):
        X = lambda x, s=s: s * x
        A(ch, 0.04, lambda P, X=X: sd_sphere(P, (X(sh - 0.005), 1.495, -0.005), 0.062 * lw * (0.86 if f else 1)))
        A(ch, 0.03, lambda P, X=X: sd_round_cone(P, (X(ax), 1.5, -0.005), (X(ax + 0.008), 1.235, -0.01), 0.047 * lw * af, 0.039 * lw * af))
        A(ch, 0.03, lambda P, X=X: sd_ellipsoid(P, (X(ax + 0.004), 1.37, 0.01), np.array([0.04, 0.075, 0.042]) * lw * af))
        A(ch, 0.02, lambda P, X=X: sd_round_cone(P, (X(ax + 0.008), 1.235, -0.01), (X(ax + 0.012), 0.99, 0.008), 0.04 * lw * af, 0.029 * lw * af))
        A(ch, 0.03, lambda P, X=X: sd_ellipsoid(P, (X(ax + 0.008), 1.16, 0.0), np.array([0.042, 0.065, 0.04]) * lw * af))
        A(ch, 0.015, lambda P, X=X: sd_round_box(P, (X(ax + 0.014), 0.925, 0.012), np.array([0.016, 0.044, 0.037]) * hf, 0.012))
        A(ch, 0.012, lambda P, X=X: sd_round_box(P, (X(ax + 0.016), 0.872, 0.019), np.array([0.019, 0.022, 0.034]) * hf, 0.011))
        A(ch, 0.008, lambda P, X=X: sd_round_cone(P, (X(ax + 0.002), 0.958, 0.038 * hf), (X(ax - 0.004), 0.912, 0.052 * hf), 0.0115 * hf, 0.0095 * hf))
    # ---- legs ----
    for s, ch in ((1, 'legL'), (-1, 'legR')):
        X = lambda x, s=s: s * x
        A(ch, 0.05, lambda P, X=X: sd_round_cone(P, (X(thx), 0.93, 0), (X(thx), 0.5, 0.012), 0.088 * lw * (1.04 if f else 1), 0.054 * lw))
        A(ch, 0.05, lambda P, X=X: sd_ellipsoid(P, (X(thx), 0.73, 0.02), np.array([0.076, 0.16, 0.072]) * lw))
        A(ch, 0.03, lambda P, X=X: sd_sphere(P, (X(thx), 0.49, 0.018), 0.05 * lw))
        A(ch, 0.03, lambda P, X=X: sd_round_cone(P, (X(thx), 0.48, 0.005), (X(thx), 0.1, -0.012), 0.05 * lw, 0.034))
        A(ch, 0.04, lambda P, X=X: sd_ellipsoid(P, (X(thx), 0.345, -0.03), np.array([0.052, 0.105, 0.05]) * lw))
        A(ch, 0.02, lambda P, X=X: sd_sphere(P, (X(thx), 0.085, -0.012), 0.036))
        fs = 0.93 if f else 1.0
        A(ch, 0.03, lambda P, X=X: sd_round_box(P, (X(thx), 0.038, 0.048 * fs), np.array([0.036, 0.028, 0.1]) * fs, 0.022))
        A(ch, 0.02, lambda P, X=X: sd_round_box(P, (X(thx + 0.003), 0.03, 0.13 * fs), np.array([0.041, 0.02, 0.04]) * fs, 0.017))
    return ops, J


def eval_ops(ops, J, P, pose='A'):
    d = np.full(len(P), 1e3, np.float32)
    cache = {}
    for op, ch, k, fn in ops:
        if ch not in cache: cache[ch] = chain_xform(P, ch, J, True) if pose == 'A' else P
        v = fn(cache[ch]).astype(np.float32)
        d = smin(d, v, k) if op == 'add' else smax(d, -v, k)
    return d


def body_sdf(p, pose='A'):
    ops, J = body_ops(p)
    return lambda P: eval_ops(ops, J, P, pose)


# ---------------- hair and beards (rest frame, head never moves between poses) ----------------
def head_sdf(P):
    d = sd_ellipsoid(P, (0, 1.758, -0.006), (0.087, 0.102, 0.104))
    d = smin(d, sd_ellipsoid(P, (0, 1.692, 0.03), (0.066, 0.072, 0.07)), 0.035)
    d = smin(d, sd_sphere(P, (0, 1.634, 0.066), 0.028), 0.025)
    return d


def hairline(P):
    """> 0 where hair grows on the scalp"""
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    front = np.clip((z - 0.02) / 0.07, 0, 1)
    side = np.clip((np.abs(x) - 0.06) / 0.03, 0, 1)
    line = 1.668 + 0.125 * front * (1 - 0.35 * side) + 0.04 * side * (1 - front) * np.clip((z + 0.02) / 0.06, 0, 1)
    return y - line


def hair_sdf(style):
    def cap(P, t):
        d = head_sdf(P) - t
        d = smax(d, -(head_sdf(P) + 0.004), 0.004)  # a shell, hollow inside
        return smax(d, -hairline(P) * 1.0, 0.012)
    def fn(P):
        if style == 'short': return cap(P, 0.013)
        if style == 'crop': return cap(P, 0.007)
        if style == 'long':
            d = cap(P, 0.016)
            d = smin(d, sd_round_box(P, (0, 1.6, -0.088), (0.085, 0.16, 0.03), 0.028), 0.03)
            for s in (1, -1): d = smin(d, sd_round_cone(P, (s * 0.083, 1.76, -0.02), (s * 0.088, 1.56, -0.05), 0.022, 0.016), 0.03)
            return smax(d, -(head_sdf(P) + 0.006), 0.004)
        if style == 'braid':
            d = cap(P, 0.014)
            for i in range(8):
                y = 1.69 - i * 0.034; r = 0.026 - i * 0.0015
                d = smin(d, sd_sphere(P, (0.004 * (i % 2 * 2 - 1), y, -0.112 - i * 0.004), r), 0.012)
            return d
        if style == 'bun':
            d = cap(P, 0.013)
            return smin(d, sd_sphere(P, (0, 1.80, -0.118), 0.042), 0.02)
        if style == 'tonsure':
            d = cap(P, 0.01)
            return smax(d, -sd_sphere(P, (0, 1.875, -0.025), 0.08), 0.006)
        if style == 'ponytail':
            d = cap(P, 0.012)
            d = smin(d, sd_sphere(P, (0, 1.735, -0.112), 0.022), 0.012)
            d = smin(d, sd_round_cone(P, (0, 1.725, -0.122), (0, 1.62, -0.135), 0.024, 0.017), 0.008)
            return smin(d, sd_round_cone(P, (0, 1.62, -0.135), (0, 1.5, -0.128), 0.017, 0.008), 0.008)
        if style == 'bob':
            d = smin(cap(P, 0.017), sd_ellipsoid(P, (0, 1.725, -0.01), (0.112, 0.118, 0.118)), 0.015)
            d = smax(d, -(head_sdf(P) + 0.006), 0.004)
            x, y, z = P[:, 0], P[:, 1], P[:, 2]
            face = np.where(z > 0.02, np.maximum(np.abs(x) - 0.072, y - 1.786), 1.0)
            d = smax(d, -face, 0.006)
            return smax(d, 1.645 - y, 0.01)
        if style == 'flowing':
            d = cap(P, 0.013)
            d = smin(d, sd_round_box(P, (0, 1.6, -0.09), (0.075, 0.15, 0.022), 0.02), 0.03)
            for s in (1, -1):
                d = smin(d, sd_round_cone(P, (s * 0.075, 1.77, -0.035), (s * 0.08, 1.55, -0.07), 0.02, 0.012), 0.02)
            return smax(d, -(head_sdf(P) + 0.005), 0.004)
        if style == 'curly':
            x, y, z = P[:, 0], P[:, 1], P[:, 2]
            n = np.sin(x * 160) * np.sin(y * 150) * np.sin(z * 155)
            return cap(P, 0.022) - n * 0.006
        if style == 'wild':
            x, y, z = P[:, 0], P[:, 1], P[:, 2]
            n = (np.sin(x * 90 + z * 40) * np.sin(y * 70 - x * 30) * np.sin(z * 80 + y * 20))
            d = cap(P, 0.026) - n * 0.008
            for s in (1, -1): d = smin(d, sd_round_cone(P, (s * 0.085, 1.75, -0.03), (s * 0.1, 1.64, -0.04), 0.024, 0.014), 0.03)
            return d
        raise ValueError(style)
    return fn


def beard_sdf(style):
    def jaw(P, t, low):
        d = smin(sd_ellipsoid(P, (0, 1.692, 0.03), (0.066, 0.072, 0.07)), sd_sphere(P, (0, 1.634, 0.066), 0.028), 0.025) - t
        d = smax(d, -(head_sdf(P) + 0.003), 0.003)
        x, y, z = P[:, 0], P[:, 1], P[:, 2]
        keep = np.minimum(1.712 - y, z + 0.02)  # below the cheekbones, in front of the ears
        d = smax(d, -keep, 0.008)
        mouth = sd_ellipsoid(P, (0, 1.674, 0.1), (0.03, 0.011, 0.03))  # keep the lips clear
        d = smax(d, -mouth, 0.006)
        if low: d = smin(d, sd_ellipsoid(P, (0, 1.6, 0.075), (0.05, 0.045 + low, 0.04)), 0.025)
        return d
    def must(P):
        d = sd_round_cone(P, (-0.028, 1.684, 0.094), (0.0, 1.69, 0.106), 0.0055, 0.0075)
        return smin(d, sd_round_cone(P, (0.028, 1.684, 0.094), (0.0, 1.69, 0.106), 0.0055, 0.0075), 0.004)
    def fn(P):
        if style == 'moustache': return must(P)
        if style == 'goatee':
            d = smax(sd_ellipsoid(P, (0, 1.632, 0.078), (0.024, 0.03, 0.022)), -(head_sdf(P) + 0.002), 0.003)
            return smin(d, must(P), 0.004)
        if style == 'forked':
            d = smin(jaw(P, 0.016, 0.0), must(P), 0.005)
            for s in (1, -1): d = smin(d, sd_round_cone(P, (s * 0.018, 1.63, 0.08), (s * 0.034, 1.52, 0.07), 0.022, 0.009), 0.015)
            return d
        if style == 'short': return smin(jaw(P, 0.009, 0), must(P), 0.004)
        if style == 'full': return smin(jaw(P, 0.02, 0.02), must(P), 0.006)
        raise ValueError(style)
    return fn


def hat_sdf(kind):
    """head gear that fits the sculpted head exactly (coif, hood, leather cap)"""
    def opening(P, rx, ry, yc):
        x, y, z = P[:, 0], P[:, 1], P[:, 2]
        e = np.sqrt((x / rx) ** 2 + ((y - yc) / ry) ** 2) - 1.0
        return np.where(z > 0.0, e * min(rx, ry), 1.0)
    def fn(P):
        y = P[:, 1]; z = P[:, 2]
        if kind == 'coif':
            d = smin(head_sdf(P) - 0.03, sd_round_cone(P, (0, 1.62, -0.03), (0, 1.53, -0.03), 0.085, 0.095), 0.04)
            d = smax(d, -(smin(head_sdf(P), sd_round_cone(P, (0, 1.64, -0.01), (0, 1.5, -0.01), 0.06, 0.07), 0.03) + 0.008), 0.004)
            d = smax(d, -opening(P, 0.066, 0.09, 1.712), 0.006)
            return smax(d, 1.52 - y, 0.01)
        if kind == 'hood':
            d = smin(head_sdf(P) - 0.042, sd_round_cone(P, (0, 1.64, -0.035), (0, 1.55, -0.04), 0.1, 0.12), 0.05)
            d = smin(d, sd_round_cone(P, (0, 1.83, -0.09), (0, 1.62, -0.22), 0.035, 0.012), 0.03)
            d = smax(d, -(smin(head_sdf(P), sd_round_cone(P, (0, 1.64, -0.01), (0, 1.5, -0.01), 0.07, 0.08), 0.03) + 0.012), 0.004)
            d = smax(d, -opening(P, 0.078, 0.1, 1.715), 0.008)
            return smax(d, 1.55 - y, 0.01)
        if kind == 'straw':
            x, y, z = P[:, 0], P[:, 1], P[:, 2]
            crown = smax(sd_ellipsoid(P, (0, 1.84, -0.006), (0.105, 0.075, 0.115)), 1.79 - y, 0.004)
            brim = sd_round_cone(P, (0, 1.795, -0.006), (0, 1.805, -0.006), 0.21, 0.2) if False else sd_round_box(P, (0, 1.8, -0.006), (0.215, 0.007, 0.215), 0.006)
            brim = smax(brim, np.hypot(x, z + 0.006) - 0.215, 0.01)
            d = smin(crown, brim, 0.015)
            return smax(d, -(head_sdf(P) + 0.004), 0.003)
        if kind == 'beret':
            d = sd_ellipsoid(P, (0.012, 1.85, -0.02), (0.118, 0.045, 0.125))
            d = smin(d, sd_round_cone(P, (0, 1.79, -0.006), (0, 1.82, -0.006), 0.1, 0.1), 0.02)
            return smax(d, -(head_sdf(P) + 0.004), 0.003)
        if kind == 'wimple':
            d = smin(head_sdf(P) - 0.018, sd_round_cone(P, (0, 1.64, -0.02), (0, 1.5, -0.02), 0.075, 0.1), 0.04)
            d = smin(d, sd_round_box(P, (0, 1.64, -0.1), (0.1, 0.16, 0.02), 0.02), 0.03)
            d = smax(d, -(smin(head_sdf(P), sd_round_cone(P, (0, 1.64, -0.01), (0, 1.5, -0.01), 0.058, 0.068), 0.03) + 0.006), 0.004)
            d = smax(d, -opening(P, 0.06, 0.068, 1.722), 0.006)
            return smax(d, 1.5 - y, 0.01)
        if kind == 'cap':
            d = head_sdf(P) - 0.022
            d = smax(d, -(head_sdf(P) + 0.006), 0.004)
            line = 1.735 + 0.05 * np.clip((z - 0.03) / 0.06, 0, 1)
            d = smax(d, line - y, 0.006)
            for s in (1, -1): d = smin(d, smax(sd_ellipsoid(P, (s * 0.098, 1.715, -0.005), (0.016, 0.05, 0.04)), -(head_sdf(P) + 0.004), 0.003), 0.01)
            return d
        raise ValueError(kind)
    return fn
