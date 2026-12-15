"""Standalone SDF sculptor & Surface Nets mesher to rebuild the Mountain Lion ('lion') mesh
in game/chars/animals.{json,bin} with authentic Puma concolor anatomy, preserving all other meshes."""
import os, sys, json, math, base64
import numpy as np
from scipy.ndimage import map_coordinates

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import charsdf as C

CHARS_DIR = os.path.normpath(os.path.join(HERE, '..', 'game', 'chars'))
SPEC_PATH = os.path.join(HERE, 'animal_spec.json')

QB = ['root', 'body', 'neck', 'head', 'jaw', 'tail', 'lf', 'rf', 'lb', 'rb', 'lf2', 'rf2', 'lb2', 'rb2']
QPAR = {'body': 'root', 'neck': 'body', 'head': 'neck', 'jaw': 'head', 'tail': 'body',
        'lf': 'body', 'rf': 'body', 'lb': 'body', 'rb': 'body',
        'lf2': 'lf', 'rf2': 'rf', 'lb2': 'lb', 'rb2': 'rb'}
ZONES = ['main', 'light', 'dark', 'eye', 'bone', 'beak', 'comb', 'hoof', 'nose', 'mane', 'spot', 'inner', 'pink']
A = lambda *v: np.array(v, np.float32)


def rmat(rx=0.0, ry=0.0, rz=0.0):
    cx, sx, cy, sy, cz, sz = math.cos(rx), math.sin(rx), math.cos(ry), math.sin(ry), math.cos(rz), math.sin(rz)
    Rx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
    Ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    Rz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return (Rz @ Ry @ Rx).astype(np.float32)


def ell(c, r, rot=None):
    c = np.asarray(c, np.float32)
    R = rmat(*rot) if rot else None
    def f(Q):
        q = Q - c
        if R is not None:
            q = q @ R
        return C.sd_ellipsoid(q, (0, 0, 0), r)
    return f


cone = lambda a, b, r1, r2: (lambda Q: C.sd_round_cone(Q, a, b, r1, r2))
sph = lambda c, r: (lambda Q: C.sd_sphere(Q, c, r))


def lion_spec():
    return {
        "name": "Mountain Lion",
        "h": 0.61,
        "body": [0.33, 0.34, 1.06],
        "leg": [0.58, 0.08],
        "neck": [0.19, 1.24, 0.19],
        "head": [0.23, 0.20, 0.25],
        "tail": 0.78,
        "col": [0.72, 0.55, 0.36],
        "dark": [0.22, 0.16, 0.12],
        "light": [0.93, 0.88, 0.8],
        "ears": True,
        "roundEars": True,
        "jaw": True,
        "paws": True,
        "cat": True,
        "hp": 95,
        "walk": 1.2,
        "run": 10.5,
        "flee": 0,
        "meat": 3,
        "stalk": 38,
        "dmg": 24,
        "num": 1.35,
        "variants": [{"w": 3}, {"w": 1, "col": [0.6, 0.5, 0.4]}],
    }


def lion_bones(S):
    bw, bh, bl = S['body']
    h = S['h']
    hx = 0.108
    legY = 0.50
    zf = 0.34
    zb = -0.35
    neck = A(0, 0.67, 0.44)
    head = A(0, 0.775, 0.655)
    jaw = head + A(0, -0.048, 0.048)
    tail = A(0, 0.67, -0.49)
    return dict(
        root=A(0, 0, 0),
        body=A(0, h, 0),
        neck=neck,
        head=head,
        jaw=jaw,
        tail=tail,
        lf=A(hx, legY, zf),
        rf=A(-hx, legY, zf),
        lb=A(hx, legY, zb),
        rb=A(-hx, legY, zb),
        lf2=A(hx, 0.24, zf + 0.01),
        rf2=A(-hx, 0.24, zf + 0.01),
        lb2=A(hx, 0.23, zb - 0.085),
        rb2=A(-hx, 0.23, zb - 0.085),
    )


def lion_prims(bp):
    """Authentic Puma concolor (Mountain Lion / Cougar) SDF sculpt."""
    P = []
    add = lambda bone, zone, k, fn: P.append(('add', bone, zone, k, fn))
    sub = lambda bone, zone, k, fn: P.append(('sub', bone, zone, k, fn))

    hb = bp['head']
    nb = bp['neck']
    tb = bp['tail']

    # ---- Torso: deep muscular chest, athletic tucked-up loin, powerful high jumping hindquarters ----
    add('body', 'main', 0.00, ell((0, 0.615, 0.21), (0.148, 0.162, 0.255)))                 # deep ribcage / chest
    add('body', 'main', 0.055, ell((0, 0.686, 0.26), (0.124, 0.102, 0.185)))                # muscular shoulder withers
    add('body', 'main', 0.065, ell((0, 0.630, -0.05), (0.122, 0.120, 0.265)))               # sleek tucked waist / loin
    add('body', 'main', 0.060, ell((0, 0.652, -0.32), (0.146, 0.138, 0.220)))               # strong feline hindquarters / rump
    add('body', 'main', 0.045, ell((0, 0.562, 0.35), (0.118, 0.110, 0.125)))                # sleek front brisket
    # Pale cream underside (tucked cleanly under chest & belly)
    add('body', 'light', 0.040, ell((0, 0.502, 0.18), (0.088, 0.066, 0.20)))
    add('body', 'light', 0.040, ell((0, 0.532, -0.06), (0.082, 0.060, 0.21)))

    # ---- Neck: athletic muscular feline neck rising cleanly to proud cougar skull ----
    add('neck', 'main', 0.050, cone(A(0, 0.648, 0.35), hb + A(0, -0.018, -0.042), 0.108, 0.076))
    add('neck', 'main', 0.040, cone(A(0, 0.688, 0.31), hb + A(0, 0.008, -0.048), 0.092, 0.064))   # defined nape
    add('neck', 'light', 0.035, cone(A(0, 0.550, 0.40), hb + A(0, -0.062, 0.005), 0.068, 0.046))  # sleek cream throat

    # ---- Head: proud sculpted cougar skull, clear muzzle bridge, whisker pads, hooded almond eyes, rounded ears ----
    add('head', 'main', 0.032, ell(hb + A(0, 0.018, 0.010), (0.102, 0.086, 0.104)))               # broad rounded cranium
    add('head', 'main', 0.020, cone(hb + A(0, 0.016, 0.055), hb + A(0, -0.008, 0.174), 0.054, 0.036)) # sculpted feline muzzle bridge
    add('head', 'main', 0.018, ell(hb + A(0, -0.012, 0.112), (0.058, 0.046, 0.065), (0.10, 0, 0))) # strong muzzle base
    for s in (1, -1):
        # Wide feline cheekbones & proud predator brow ridges
        add('head', 'main', 0.022, sph(hb + A(s * 0.066, -0.016, 0.036), 0.048))                   # broad cheek / zygoma
        add('head', 'main', 0.012, ell(hb + A(s * 0.046, 0.048, 0.084), (0.026, 0.016, 0.030), (0, -s * 0.25, -s * 0.16))) # fierce brow
        # Clear forward-facing almond predator eyes seated neatly under the brow
        add('head', 'eye', 0.004, ell(hb + A(s * 0.052, 0.024, 0.098), (0.019, 0.016, 0.018)))
        # Puffed pale feline whisker pads (muzzle cushions) + dark whisker-edge marks
        add('head', 'light', 0.010, sph(hb + A(s * 0.029, -0.028, 0.160), 0.027))
        add('head', 'dark', 0.005, sph(hb + A(s * 0.039, -0.034, 0.145), 0.014))
        # Prominent rounded cougar ears: dark ear backs + pale inner hollows
        ear_c = hb + A(s * 0.072, 0.104, -0.006)
        add('head', 'dark', 0.009, ell(ear_c, (0.031, 0.052, 0.020), (-0.12, -s * 0.22, -s * 0.26)))
        add('head', 'inner', 0.004, ell(ear_c + A(s * 0.002, -0.003, 0.013), (0.020, 0.036, 0.010), (-0.12, -s * 0.22, -s * 0.26)))

    # Prominent broad triangular cougar nose leather & solid pale chin / lower jaw
    add('head', 'nose', 0.006, ell(hb + A(0, -0.004, 0.204), (0.026, 0.020, 0.018)))
    add('jaw', 'light', 0.012, cone(hb + A(0, -0.048, 0.055), hb + A(0, -0.054, 0.156), 0.036, 0.026))
    add('jaw', 'light', 0.008, sph(hb + A(0, -0.054, 0.162), 0.022))

    # ---- Tail: iconic long heavy S-curved cougar tail (9 smooth segments + dark tip) ----
    # Cubic Bezier from rump (0, 0.67, -0.49) sweeping gracefully down and curling up at the dark tip
    p0 = tb + A(0, -0.01, -0.01)
    p1 = tb + A(0, -0.14, -0.25)
    p2 = tb + A(0, -0.46, -0.34)
    p3 = tb + A(0, -0.38, -0.66)
    n_seg = 9
    pts = []
    for i in range(n_seg + 1):
        u = i / n_seg
        om = 1.0 - u
        pt = (om**3) * p0 + 3 * (om**2) * u * p1 + 3 * om * (u**2) * p2 + (u**3) * p3
        pts.append(pt.astype(np.float32))
    for i in range(n_seg):
        r1 = 0.045 - i * 0.0012
        r2 = 0.045 - (i + 1) * 0.0012
        z = 'dark' if i >= n_seg - 2 else 'main'
        add('tail', z, 0.024 if i == 0 else 0.016, cone(pts[i], pts[i + 1], r1, r2))
    add('tail', 'dark', 0.008, sph(pts[-1], 0.034))

    # ---- Legs: powerful athletic feline limbs, muscular shoulders & thighs, crisp hocks, broad cat paws ----
    for n in ('lf', 'rf', 'lb', 'rb'):
        p = bp[n]
        k = bp[n + '2']
        back = n[1] == 'b'
        x = p[0]
        sx = 1.0 if x > 0 else -1.0
        if not back:
            # Sloping muscular feline shoulder blade + strong upper foreleg
            add(n, 'main', 0.050, ell(A(x * 1.06, 0.56, p[2] - 0.01), (0.068, 0.135, 0.095), (0.22, 0, 0)))
            elbow = A(x, 0.34, p[2] - 0.035)
            add(n, 'main', 0.025, cone(A(x, 0.50, p[2] + 0.01), elbow, 0.062, 0.048))
            add(n, 'main', 0.020, cone(elbow, k, 0.046, 0.038))
            # Lower foreleg (radius/wrist) + broad rounded cat paw
            foot = A(x, 0.045, k[2] + 0.015)
            add(n + '2', 'main', 0.014, sph(k, 0.038))
            add(n + '2', 'main', 0.014, cone(k, foot, 0.037, 0.032))
            add(n + '2', 'main', 0.018, ell(A(x, 0.034, foot[2] + 0.026), (0.046, 0.034, 0.062)))
        else:
            # Massive muscular feline thigh sweeping forward-down to knee, then back to crisp hock
            add(n, 'main', 0.055, ell(A(x * 1.04, 0.54, p[2] + 0.02), (0.076, 0.155, 0.118), (-0.18, 0, 0)))
            stifle = A(x, 0.36, p[2] + 0.045)
            add(n, 'main', 0.025, cone(A(x, 0.50, p[2] - 0.01), stifle, 0.068, 0.052))
            add(n, 'main', 0.020, cone(stifle, k, 0.048, 0.037))
            # Crisp backward-angled hock + vertical lower hind leg + broad feline paw
            foot = A(x, 0.045, k[2] + 0.035)
            add(n + '2', 'main', 0.014, sph(k, 0.038))
            add(n + '2', 'main', 0.014, cone(k, foot, 0.035, 0.030))
            add(n + '2', 'main', 0.018, ell(A(x, 0.034, foot[2] + 0.026), (0.045, 0.034, 0.064)))

    return P


def eval_sdf(P, Q):
    d = np.full(len(Q), 1e3, np.float32)
    for op, bone, zone, k, fn in P:
        val = fn(Q).astype(np.float32)
        if op == 'add':
            d = C.smin(d, val, k)
        else:
            d = C.smax(d, -val, k)
    return d


def surface_nets(sdf_fn, lo, hi, step=0.012):
    """Vectorized Surface Nets isosurface extraction in pure NumPy (symmetric in X)."""
    nx = int(math.ceil((hi[0] - lo[0]) / step)) + 1
    ny = int(math.ceil((hi[1] - lo[1]) / step)) + 1
    nz = int(math.ceil((hi[2] - lo[2]) / step)) + 1
    # Make nx odd so x=0 aligns cleanly
    if nx % 2 == 0:
        nx += 1
    hx = (nx - 1) * step * 0.5
    xs = np.linspace(-hx, hx, nx, dtype=np.float32)
    ys = lo[1] + np.arange(ny, dtype=np.float32) * step
    zs = lo[2] + np.arange(nz, dtype=np.float32) * step

    # Evaluate coarse grid first (2x step) to skip empty space
    vol = np.full((nx, ny, nz), 1.0, np.float32)
    # Batch evaluate Y-slabs directly (grid is ~46 x 85 x 175 = ~680k pts -> super fast!)
    XZ = np.stack(np.meshgrid(xs, zs, indexing='ij'), -1).reshape(-1, 2)
    for j in range(ny):
        Q = np.empty((len(XZ), 3), np.float32)
        Q[:, 0] = XZ[:, 0]
        Q[:, 1] = ys[j]
        Q[:, 2] = XZ[:, 1]
        vol[:, j, :] = sdf_fn(Q).reshape(nx, nz)

    # Identify active cells (corners have sign change)
    c000 = vol[:-1, :-1, :-1]
    c100 = vol[1:,  :-1, :-1]
    c010 = vol[:-1, 1:,  :-1]
    c110 = vol[1:,  1:,  :-1]
    c001 = vol[:-1, :-1, 1:]
    c101 = vol[1:,  :-1, 1:]
    c011 = vol[:-1, 1:,  1:]
    c111 = vol[1:,  1:,  1:]

    corners = np.stack([c000, c100, c010, c110, c001, c101, c011, c111], axis=-1)
    inside = corners < 0
    cnt = inside.sum(axis=-1)
    active = (cnt > 0) & (cnt < 8)
    ai, aj, ak = np.nonzero(active)
    n_verts = len(ai)

    cell_to_v = np.full((nx - 1, ny - 1, nz - 1), -1, np.int32)
    cell_to_v[ai, aj, ak] = np.arange(n_verts, dtype=np.int32)

    # Compute Surface Nets vertex position inside each active cell by averaging zero-crossing edge points
    EDGES = [
        (0, 1, (0, 0, 0), (1, 0, 0)), (2, 3, (0, 1, 0), (1, 1, 0)),
        (4, 5, (0, 0, 1), (1, 0, 1)), (6, 7, (0, 1, 1), (1, 1, 1)),
        (0, 2, (0, 0, 0), (0, 1, 0)), (1, 3, (1, 0, 0), (1, 1, 0)),
        (4, 6, (0, 0, 1), (0, 1, 1)), (5, 7, (1, 0, 1), (1, 1, 1)),
        (0, 4, (0, 0, 0), (0, 0, 1)), (1, 5, (1, 0, 0), (1, 0, 1)),
        (2, 6, (0, 1, 0), (0, 1, 1)), (3, 7, (1, 1, 0), (1, 1, 1)),
    ]
    ac = corners[ai, aj, ak]  # (n_verts, 8)
    vpos = np.zeros((n_verts, 3), np.float32)
    ecnt = np.zeros(n_verts, np.float32)
    for e0, e1, o0, o1 in EDGES:
        a = ac[:, e0]
        b = ac[:, e1]
        cross = (a < 0) != (b < 0)
        if not np.any(cross):
            continue
        t = a[cross] / (a[cross] - b[cross] - 1e-12)
        p0 = np.array(o0, np.float32)
        p1 = np.array(o1, np.float32)
        vpos[cross] += p0 + t[:, None] * (p1 - p0)
        ecnt[cross] += 1.0
    vpos /= np.maximum(ecnt[:, None], 1.0)
    V = np.stack([
        xs[ai] + vpos[:, 0] * step,
        ys[aj] + vpos[:, 1] * step,
        zs[ak] + vpos[:, 2] * step,
    ], axis=-1).astype(np.float32)

    # Emit quads for every sign-changing grid edge
    tris = []

    def add_quads(v0, v1, v2, v3, flip):
        ok = (v0 >= 0) & (v1 >= 0) & (v2 >= 0) & (v3 >= 0)
        if not np.any(ok):
            return
        q0, q1, q2, q3, fl = v0[ok], v1[ok], v2[ok], v3[ok], flip[ok]
        t1 = np.where(fl[:, None], np.stack([q0, q2, q1], 1), np.stack([q0, q1, q2], 1))
        t2 = np.where(fl[:, None], np.stack([q0, q3, q2], 1), np.stack([q0, q2, q3], 1))
        tris.append(t1)
        tris.append(t2)

    # X-edges: (i..i+1, j, k) with j in 1..ny-2, k in 1..nz-2
    ax0 = vol[:-1, 1:-1, 1:-1] < 0
    ax1 = vol[1:,  1:-1, 1:-1] < 0
    cx = ax0 != ax1
    ii, jj, kk = np.nonzero(cx)
    if len(ii):
        j1, k1 = jj + 1, kk + 1
        add_quads(
            cell_to_v[ii, j1 - 1, k1 - 1],
            cell_to_v[ii, j1,     k1 - 1],
            cell_to_v[ii, j1,     k1    ],
            cell_to_v[ii, j1 - 1, k1    ],
            ax1[ii, jj, kk],
        )

    # Y-edges: (i, j..j+1, k)
    ay0 = vol[1:-1, :-1, 1:-1] < 0
    ay1 = vol[1:-1, 1:,  1:-1] < 0
    cy = ay0 != ay1
    ii, jj, kk = np.nonzero(cy)
    if len(ii):
        i1, k1 = ii + 1, kk + 1
        add_quads(
            cell_to_v[i1 - 1, jj, k1 - 1],
            cell_to_v[i1 - 1, jj, k1    ],
            cell_to_v[i1,     jj, k1    ],
            cell_to_v[i1,     jj, k1 - 1],
            ay1[ii, jj, kk],
        )

    # Z-edges: (i, j, k..k+1)
    az0 = vol[1:-1, 1:-1, :-1] < 0
    az1 = vol[1:-1, 1:-1, 1: ] < 0
    cz = az0 != az1
    ii, jj, kk = np.nonzero(cz)
    if len(ii):
        i1, j1 = ii + 1, jj + 1
        add_quads(
            cell_to_v[i1 - 1, j1 - 1, kk],
            cell_to_v[i1,     j1 - 1, kk],
            cell_to_v[i1,     j1,     kk],
            cell_to_v[i1 - 1, j1,     kk],
            az1[ii, jj, kk],
        )

    F = np.concatenate(tris, axis=0).astype(np.int32)

    # Check winding: compute signed volume; flip if negative
    v0, v1, v2 = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]
    signed_vol = np.sum(np.einsum('ij,ij->i', v0, np.cross(v1, v2))) / 6.0
    if signed_vol < 0:
        F = F[:, [0, 2, 1]]

    # Taubin smoothing (3 passes) + 2 Newton projection steps back onto exact SDF d=0!
    n = len(V)
    deg = np.zeros(n, np.float32)
    e_u = np.concatenate([F[:, 0], F[:, 1], F[:, 2], F[:, 1], F[:, 2], F[:, 0]])
    e_v = np.concatenate([F[:, 1], F[:, 2], F[:, 0], F[:, 0], F[:, 1], F[:, 2]])
    np.add.at(deg, e_u, 1.0)
    deg = np.maximum(deg, 1.0)[:, None]
    for _ in range(3):
        for lam in (0.45, -0.47):
            acc = np.zeros_like(V)
            np.add.at(acc, e_u, V[e_v])
            avg = acc / deg
            V = V + lam * (avg - V)

    # Project vertices accurately onto SDF = 0 via numerical gradient
    eps = 0.0025
    for _ in range(2):
        d0 = sdf_fn(V)
        gx = (sdf_fn(V + A(eps, 0, 0)) - d0) / eps
        gy = (sdf_fn(V + A(0, eps, 0)) - d0) / eps
        gz = (sdf_fn(V + A(0, 0, eps)) - d0) / eps
        gn = np.stack([gx, gy, gz], -1)
        gl = np.maximum(np.linalg.norm(gn, axis=-1, keepdims=True), 1e-6)
        V = V - np.clip(d0, -step, step)[:, None] * (gn / gl)

    return V.astype(np.float32), F.astype(np.uint16)


def compute_normals(V, F):
    N = np.zeros_like(V)
    fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    for k in range(3):
        np.add.at(N, F[:, k], fn)
    l = np.maximum(np.linalg.norm(N, axis=-1, keepdims=True), 1e-6)
    return N / l


def compute_sdf_ao(sdf_fn, V, N):
    """Fast, smooth SDF ambient occlusion matching animals_build.py shading."""
    ao = np.ones(len(V), np.float32)
    for step_d, w in ((0.025, 0.28), (0.065, 0.36), (0.14, 0.36)):
        d = sdf_fn(V + N * step_d)
        occ = np.clip((step_d - d) / step_d, 0.0, 1.0)
        ao -= occ * w * 0.65
    # Slight underside darkening
    ao *= np.clip(0.84 + 0.16 * (N[:, 1] * 0.5 + 0.5), 0.72, 1.0)
    return np.clip(ao, 0.35, 1.0)


def main():
    S = lion_spec()
    bp = lion_bones(S)
    P = lion_prims(bp)
    sdf_fn = lambda Q: eval_sdf(P, Q)

    print("Extracting Surface Nets mesh for Mountain Lion...")
    V, F = surface_nets(sdf_fn, lo=(-0.34, -0.02, -1.26), hi=(0.34, 0.98, 0.94), step=0.019)
    print(f"Sculpted lion: {len(V)} verts, {len(F)} tris")

    # Zone assignment from additive primitives + crisp explicit cougar facial markings (eyes, nose, dark muzzle border)
    add_prims = [(b, z, fn) for op, b, z, k, fn in P if op == 'add']
    ds = np.stack([fn(V) for _, _, fn in add_prims], axis=1)
    zone = np.array([ZONES.index(add_prims[i][1]) for i in ds.argmin(axis=1)], np.uint8)
    hb = bp['head']
    zi = {z: i for i, z in enumerate(ZONES)}
    # Crisp almond predator eyes + dark tear-corner accents
    for s in (1, -1):
        ex, ey, ez = hb[0] + s * 0.052, hb[1] + 0.024, hb[2] + 0.098
        ed = np.sqrt(((V[:, 0] - ex) / 0.021)**2 + ((V[:, 1] - ey) / 0.017)**2 + ((V[:, 2] - ez) / 0.022)**2)
        zone[ed < 1.0] = zi['eye']
        # Classic dark cougar muzzle side-line behind whisker pads
        mx, my, mz = hb[0] + s * 0.040, hb[1] - 0.026, hb[2] + 0.142
        md = np.sqrt(((V[:, 0] - mx) / 0.016)**2 + ((V[:, 1] - my) / 0.015)**2 + ((V[:, 2] - mz) / 0.018)**2)
        zone[(md < 1.0) & (zone != zi['eye'])] = zi['dark']
    # Crisp cougar nose leather right on the front tip of the snout
    nx, ny, nz = hb[0], hb[1] - 0.004, hb[2] + 0.208
    nd = np.sqrt(((V[:, 0] - nx) / 0.030)**2 + ((V[:, 1] - ny) / 0.024)**2 + ((V[:, 2] - nz) / 0.032)**2)
    zone[nd < 1.0] = zi['nose']

    # Smooth bone skinning weights (up to 4 bones per vertex)
    bones = sorted(set(b for b, _, _ in add_prims))
    D = np.stack([ds[:, [i for i, p in enumerate(add_prims) if p[0] == b]].min(axis=1) for b in bones], axis=1)
    dmin = D.min(axis=1, keepdims=True)
    W = np.exp(-np.maximum(D - dmin, 0.0) / 0.024)
    idx = np.argsort(-W, axis=1)[:, :4]
    w = np.take_along_axis(W, idx, axis=1)
    w[w < 0.03] = 0
    w /= np.maximum(w.sum(axis=1, keepdims=True), 1e-6)
    si = np.array([[QB.index(bones[j]) for j in row] for row in idx], np.uint8)
    sw = np.round(w * 255).astype(np.uint8)

    N = compute_normals(V, F)
    ao = compute_sdf_ao(sdf_fn, V, N)

    # Ground paws cleanly at y = 0
    ymin = float(V[:, 1].min())
    V[:, 1] -= ymin
    bp_out = {k: [float(v[0]), float(v[1] - ymin if k != 'root' else 0.0), float(v[2])] for k, v in bp.items()}

    new_lion = dict(
        pos=V,
        index=F,
        zone=zone,
        ao=np.clip(ao * 255, 0, 255).astype(np.uint8),
        si=si,
        sw=sw,
        bones=QB,
        parent=QPAR,
        bp=bp_out,
    )

    # Load existing animals.json + animals.b64.txt and replace ONLY 'lion'
    j_path = os.path.join(CHARS_DIR, 'animals.json')
    b64_path = os.path.join(CHARS_DIR, 'animals.b64.txt')
    j = json.load(open(j_path, 'r'))
    bin_data = base64.b64decode(open(b64_path, 'r').read())

    meshes = {}
    for k, e in j['meshes'].items():
        if k == 'lion':
            meshes[k] = new_lion
            continue
        m = {f: np.frombuffer(bin_data, dtype=e[f][2], count=e[f][1], offset=e[f][0]).copy()
             for f in e if isinstance(e[f], list) and len(e[f]) == 3 and isinstance(e[f][2], str)}
        m.update({f: e[f] for f in ('count', 'bones', 'parent', 'bp') if f in e})
        meshes[k] = m

    blob = bytearray()
    toc = {}
    def put(arr, dt):
        a = np.ascontiguousarray(arr, dtype=dt).ravel()
        off = len(blob)
        blob.extend(a.tobytes())
        while len(blob) % 4:
            blob.append(0)
        return [off, int(a.size), np.dtype(dt).name]

    for name, m in meshes.items():
        pos = np.asarray(m['pos'], np.float32).reshape(-1)
        ao_arr = np.asarray(m['ao'])
        if ao_arr.dtype != np.uint8:
            ao_arr = np.clip(ao_arr * 255, 0, 255).astype(np.uint8)
        toc[name] = {
            'count': int(len(pos) // 3),
            'pos': put(pos, np.float32),
            'index': put(np.asarray(m['index']).reshape(-1), np.uint16),
            'zone': put(m['zone'], np.uint8),
            'ao': put(ao_arr, np.uint8),
            'si': put(m['si'], np.uint8),
            'sw': put(m['sw'], np.uint8),
            'bones': m.get('bones'),
            'parent': m.get('parent'),
            'bp': m.get('bp'),
        }

    # Atomic validate & write
    raw_bytes = bytes(blob)
    b64_text = base64.b64encode(raw_bytes).decode('ascii')
    open(b64_path + '.tmp', 'w').write(b64_text)
    json.dump({'meshes': toc, 'zones': j['zones']}, open(j_path + '.tmp', 'w'))
    jj = json.load(open(j_path + '.tmp', 'r'))
    bb = base64.b64decode(open(b64_path + '.tmp', 'r').read())
    for k, e in jj['meshes'].items():
        for f in ('pos', 'index', 'zone', 'ao', 'si', 'sw'):
            o, c, dt = e[f]
            assert o + c * np.dtype(dt).itemsize <= len(bb), (k, f)
        assert np.frombuffer(bb, np.uint16, e['index'][1], e['index'][0]).max() < e['count'], k
    os.replace(b64_path + '.tmp', b64_path)
    os.replace(j_path + '.tmp', j_path)

    # Also update animal_spec.json lion entry
    if os.path.exists(SPEC_PATH):
        sp = json.load(open(SPEC_PATH, 'r'))
        sp['lion'] = S
        json.dump(sp, open(SPEC_PATH, 'w'))

    print(f"Updated {b64_path} ({len(raw_bytes)} bytes raw, {len(toc)} meshes). Lion minY={V[:,1].min():.4f}, maxY={V[:,1].max():.3f}, lenZ={V[:,2].max()-V[:,2].min():.3f}")


if __name__ == '__main__':
    main()
