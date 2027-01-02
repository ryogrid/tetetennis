#!/usr/bin/env python3
"""Builds the players' body: src/entities/player/figure.bin and skin.webp.

    git clone --depth 1 https://github.com/makehumancommunity/makehuman
    pip install numpy scipy pillow
    python3 scripts/figure/build.py path/to/makehuman

Body, face and hands are the MakeHuman base mesh (CC0), shaped into an athlete and moved into the
game's bind pose with the game's limb lengths; the clothes are cut from its clothes helper and hung on
the body by a small cloth simulation; shoes, sweatbands and racket come from parts.mjs.
"""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

import garments
import grip
import mh
import skin
from cloth import edges_of, normals, smoothing, subdivide
from thin import thin
from pose import BIND, BONES, M, Posed, quat, smooth

HERE = Path(__file__).resolve().parent
OUT = HERE.parent.parent / 'src' / 'entities' / 'player'
ID = {n: i for i, n in enumerate(BONES)}
H, S = BIND['thighR'][0], BIND['arm0R'][0]
ARM = (BIND['elbowR'][0] - S) / M['upperArmLen']
ANKLE = BIND['footR'][0]
SOCK_TOP = ANKLE[1] + 0.115
L = M['upperArmLen']

lin = lambda c: np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
hexc = lambda h: lin(np.array([(h >> s & 255) / 255 for s in (16, 8, 0)]))


# ---------------------------------------------------------------- weights
def put(w, name, side, a):
    """Adds `a` to the bones of the side a vertex is on."""
    for s, on in (('R', side > 0), ('L', side <= 0)):
        col = ID.get(name + s)
        w[on, col] += a[on]


def weigh(p, g, arm_kind='wrist'):
    """Game weights from the share `g` of every body region. Within a limb they follow the bones' own scheme:
    swing at the joint, all of the twist at the far end."""
    w = np.zeros((len(p), len(BONES)))
    side = np.where(p[:, 0] >= 0, 1, -1)
    y = p[:, 1]
    hy = H[1]
    a = smooth(hy + 0.07, hy + 0.21, y)
    b = smooth(hy + 0.24, hy + 0.40, y)
    for name, part in (('pelvis', 1 - a), ('spine', a * (1 - b)), ('chest', a * b)):
        w[:, ID[name]] += g['trunk'] * part
    w[:, ID['neck']] += g['neck']
    w[:, ID['head']] += g['head']
    put(w, 'clav', side, g['clav'])
    t = (np.abs(p) * [1, 0, 0] + p * [0, 1, 1] - S) @ ARM
    up = t < L
    e = np.where(up, smooth(L - 0.055, L, t), 1 - smooth(L, L + 0.055, t))
    u = np.clip(t / (L * 0.8), 0, 1) * 2
    f = np.clip((t - L - 0.04) / (M['wristLen'] * 0.75), 0, 1) * 2
    for name, part in (
            ('arm0', up * (1 - e) * np.clip(1 - u, 0, 1)), ('armMid', up * (1 - e) * (1 - np.abs(u - 1))),
            ('arm', up * (1 - e) * np.clip(u - 1, 0, 1)), ('elbow', e),
            ('fore', ~up * (1 - e) * np.clip(1 - f, 0, 1)), ('foreMid', ~up * (1 - e) * (1 - np.abs(f - 1))),
            (arm_kind, ~up * (1 - e) * np.clip(f - 1, 0, 1))):
        put(w, name, side, g['arm'] * part)
    t = hy - y
    T = M['thighLen']
    up = t < T
    e = np.where(up, smooth(T - 0.07, T, t), 1 - smooth(T, T + 0.07, t))
    h = 1 - smooth(0.02, 0.12, t)
    u = smooth(0.05, T * 0.8, t)
    foot = 1 - smooth(ANKLE[1] - 0.01, ANKLE[1] + 0.045, y)
    for name, part in (
            ('hipHalf', up * h), ('thigh0', up * (1 - h) * (1 - e) * (1 - u)), ('thigh', up * (1 - h) * (1 - e) * u),
            ('knee', e * np.where(up, 1 - h, 1)), ('shin', ~up * (1 - e) * (1 - foot)), ('foot', ~up * (1 - e) * foot)):
        put(w, name, side, g['leg'] * part)
    return w / np.maximum(w.sum(1, keepdims=True), 1e-9)


def soften(g, tris, n, rounds):
    A = smoothing(n, edges_of(tris))
    out = {}
    for k, x in g.items():
        for _ in range(rounds):
            x = 0.4 * x + 0.6 * (A @ x)
        out[k] = x
    return out


REGIONS = ('trunk', 'neck', 'head', 'clav', 'arm', 'leg')


def shares(posed):
    """How much of each vertex belongs to every region of the body: as it is, by hand, and softened for `weigh`;
    and the triangles of the whole skin."""
    mhw, g = posed.mhw, dict(posed.g)
    g['neck'] = sum(mhw[b] for b in ('neck01', 'neck02', 'neck03'))
    g['head'] = np.clip(g['head'] - mhw['neck02'] - mhw['neck03'], 0, 1)
    g['trunk'] = g['trunk'] + mhw['spine01']
    hand = {s: sum(w for b, w in mhw.items() if b.endswith(s) and b.split('.')[0].startswith(('wrist', 'metacarpal', 'finger'))) for s in 'RL'}
    base = posed.base
    quads = np.array([[q for q, _ in f] for f, gr in zip(base.faces, base.groups) if gr == 'body'])
    tris = np.concatenate([quads[:, [0, 1, 2]], quads[:, [0, 2, 3]]])
    soft = {k: g[k] * 1.0 for k in REGIONS}
    soft['arm'] = soft['arm'] + hand['R'] + hand['L']
    soft['leg'] = soft['leg'] + g['foot']
    return g, hand, soften(soft, tris, len(posed.v), 2), tris


# ------------------------------------------------------------------ shade
def sky_light(points, n, blockers, dirs=160, res=150):
    """How much of the sky each point sees past the whole figure, 0..1 (point splats as shadow maps)."""
    rnd = np.random.default_rng(1)
    i = np.arange(dirs) + 0.5
    up = 1 - 1.55 * i / dirs  # down to 33 degrees under the horizon: the court throws light back
    a = i * 2.39996 + rnd.uniform(0, 6)
    D = np.stack([np.cos(a) * np.sqrt(1 - up ** 2), up, np.sin(a) * np.sqrt(1 - up ** 2)], 1)
    got, all_ = np.zeros(len(points)), np.zeros(len(points))
    cell = 0.011
    for d, u in zip(D, up):
        x = np.cross(d, [0.3, 0.2, 1])
        x /= np.linalg.norm(x)
        z = np.cross(d, x)
        q = np.stack([blockers @ x, blockers @ z], 1) / cell
        lo = np.floor(q.min(0)).astype(int) - 1
        size = np.ceil(q.max(0)).astype(int) - lo + 2
        c = np.floor(q).astype(int) - lo
        depth = np.full(size[0] * size[1], -9.0)
        np.maximum.at(depth, c[:, 0] * size[1] + c[:, 1], blockers @ d)
        pq = np.floor(np.stack([points @ x, points @ z], 1) / cell).astype(int) - lo
        pq = np.clip(pq, 0, size - 1)
        facing = np.maximum(0, n @ d) * (0.55 + 0.45 * max(u, 0))
        seen = points @ d > depth[pq[:, 0] * size[1] + pq[:, 1]] - 0.016
        got += facing * seen
        all_ += facing
    return got / np.maximum(all_, 1e-6)


# ------------------------------------------------------------------ parts
class Part:
    def __init__(self, pos, tris, weights, nrm=None, color=None, uv=None, drape=None):
        n = len(pos)
        self.pos, self.tris, self.w = pos, tris, weights
        self.nrm = normals(pos, tris) if nrm is None else nrm
        self.color = np.ones((n, 4)) if color is None else color
        self.uv = np.zeros((n, 2)) if uv is None else uv
        self.drape = np.zeros(n) if drape is None else drape
        self.coarse = tris

    def thinned(self, fine, coarse, **how):
        """Draws with about `fine` triangles, and with `coarse` of them from afar and for the shadow."""
        seams = np.c_[self.color[:, :3] * 0.6, self.color[:, 3:], self.uv * 1.5, self.w * 2.5]
        (a, _), (b, _) = thin(self.pos, self.tris, (fine, coarse), extra=seams, **how)
        used, a = np.unique(a, return_inverse=True)
        place = np.zeros(len(self.pos), int)
        place[used] = np.arange(len(used))
        for k in ('pos', 'nrm', 'color', 'uv', 'drape', 'w'):
            setattr(self, k, getattr(self, k)[used])
        self.tris, self.coarse = a.reshape(-1, 3), place[b]
        return self

    @staticmethod
    def join(parts):
        at = np.cumsum([0] + [len(p.pos) for p in parts])
        o = Part.__new__(Part)
        for k in ('pos', 'nrm', 'color', 'uv', 'drape', 'w'):
            setattr(o, k, np.concatenate([getattr(p, k) for p in parts]))
        o.tris = np.concatenate([p.tris + a for p, a in zip(parts, at)])
        o.coarse = np.concatenate([p.coarse + a for p, a in zip(parts, at)])
        return o


def from_json(d):
    n = len(d['position']) // 3
    w = np.zeros((n, len(BONES)))
    idx, val = np.array(d['skinIndex']).reshape(n, 4), np.array(d['skinWeight']).reshape(n, 4)
    for k in range(4):
        np.add.at(w, (np.arange(n), idx[:, k]), val[:, k])
    c = np.array(d['color']).reshape(n, 4)
    return Part(np.array(d['position']).reshape(n, 3), np.array(d['index']).reshape(-1, 3), w, np.array(d['normal']).reshape(n, 3), c)


def main(root):
    base = mh.load(root)
    posed = Posed(base)
    v = posed.v
    mhw = posed.mhw
    g, hand, smoothg, allt = shares(posed)
    neck = g['neck']
    regions = REGIONS

    # --- clothes
    bare = garments.skin_points(posed)
    shorts, ts = garments.shorts(posed, bare)
    worn = garments.skin_points(posed, [(shorts, normals(shorts, ts))])
    shirt, tt = garments.shirt(posed, worn)

    # --- skin: the left hand open, the right one and a second left one round the handle
    quads = np.array([[q for q, _ in f] for f, gr in zip(base.faces, base.groups) if gr == 'body'])
    uvs = np.array([[u for _, u in f] for f, gr in zip(base.faces, base.groups) if gr == 'body'])
    tri = np.concatenate([quads[:, [0, 1, 2]], quads[:, [0, 2, 3]]])
    tuv = np.concatenate([uvs[:, [0, 1, 2]], uvs[:, [0, 2, 3]]])
    c = v[tri].mean(1)
    a = (np.abs(c) * [1, 0, 0] + c * [0, 1, 1] - S) @ ARM
    on_arm = g['arm'] + hand['R'] + hand['L'] > 0.5
    covered = np.where(on_arm[tri].all(1), a < garments.SLEEVE - 0.06, c[:, 1] < M['shoulderHeight'] - 0.045 + 0.034 * smooth(-0.03, -0.06, c[:, 2]))
    leg = c[:, 1] < garments.LEG_END + 0.05
    keep = (~covered | leg) & (c[:, 1] > ANKLE[1] + 0.07)
    inside = (c[:, 1] < 1.65) & (c[:, 1] > 1.598) & (np.abs(c[:, 0]) < 0.03) & (c[:, 2] > -0.118) & (c[:, 2] < -0.05)
    keep &= ~inside  # the cavity of the mouth
    tri, tuv = tri[keep], tuv[keep]

    held = grip.fit(posed, 'R')
    parts = []
    shade_of = {}

    def skin_part(sel, pos, w, name):
        pairs = np.stack([tri[sel].ravel(), tuv[sel].ravel()], 1)
        uniq, inv = np.unique(pairs, axis=0, return_inverse=True)
        t = inv.reshape(-1, 3)
        # normals across the seams of the layout
        vid = uniq[:, 0]
        nn = normals(pos, tri[sel])
        p = Part(pos[vid], t, w[vid], nn[vid], uv=base.vt[uniq[:, 1]])
        p.vid = vid
        parts.append(p)
        shade_of[name] = p
        return p

    body_w = weigh(v, smoothg)
    is_hand = {s: (hand[s][tri] > 0.5).all(1) for s in 'RL'}
    skin_part(~(is_hand['R'] | is_hand['L']), v, body_w, 'body')

    only = lambda name: np.eye(len(BONES))[np.full(len(v), ID[name])]
    R = quat(BIND['handR'][1])
    fist = held @ R.T + BIND['handR'][0]
    # the heel of the hand stays with the forearm, so that the wrist bends and does not break
    palm = smooth(0.25, 0.75, sum(w for b, w in mhw.items() if b.endswith('.R') and b.split('.')[0].startswith(('metacarpal', 'finger'))))[:, None]
    near = smooth(0.0, 0.03, np.linalg.norm(fist - BIND['wristR'][0], axis=1))[:, None] * (1 - palm) + palm
    near = np.where(hand['R'][:, None] > 0.98, near, 0)
    fist = np.where(hand['R'][:, None] > 0.02, fist * near + v * (1 - near), v)
    skin_part(is_hand['R'], fist, only('handR') * near + only('wristR') * (1 - near), 'fist')
    f = np.array([-1, 1, 1])
    p = parts[-1]
    lw = np.zeros_like(p.w)
    lw[:, ID['handL']], lw[:, ID['wristL']] = p.w[:, ID['handR']], p.w[:, ID['wristR']]
    # (both belong to the hand that closes: it is drawn in only while the racket is held with two hands)
    lw[:, ID['handL']] += lw[:, ID['wristL']]
    lw[:, ID['wristL']] = 0
    left = Part(p.pos * f, p.tris[:, ::-1], lw, p.nrm * f, uv=p.uv)
    left.vid = p.vid
    parts.append(left)
    rest = posed.bent('L', np.array([[0, 0.2, 0.25], [0.28, 0.35, 0.2], [0.36, 0.42, 0.25], [0.42, 0.46, 0.28], [0.46, 0.5, 0.3]]), thumb=(0.1, 0))
    moved = rest - base.v
    # carry the bent fingers over by the same map that placed the hand
    idx = np.flatnonzero(hand['L'] > 0.5)
    A, *_ = np.linalg.lstsq(np.c_[base.v[idx], np.ones(len(idx))], v[idx], rcond=None)
    relaxed = v + moved @ A[:3]
    near = smooth(0.0, 0.03, np.linalg.norm(relaxed - BIND['wristL'][0], axis=1))[:, None]
    skin_part(is_hand['L'], relaxed, only('openL'), 'open')

    # --- eyes
    eyes = []
    for s, sx in (('R', 1), ('L', -1)):
        ids = np.unique([q for fc, gr in zip(base.faces, base.groups) if gr == f'helper-{"r" if s == "R" else "l"}-eye' for q, _ in fc])
        lo, hi = v[ids].min(0), v[ids].max(0)
        ctr, r = (lo + hi) / 2, (hi - lo).max() / 2
        nu, nv = 28, 20
        th, ph = np.meshgrid(np.linspace(0, np.pi, nv), np.arange(nu) / nu * 2 * np.pi, indexing='ij')
        d = np.stack([np.sin(th) * np.cos(ph), np.sin(th) * np.sin(ph), -np.cos(th)], -1).reshape(-1, 3)
        q = np.arange(nu * nv).reshape(nv, nu)
        t = []
        for i in range(nv - 1):
            for j in range(nu):
                a_, b_, c_, d_ = q[i, j], q[i, (j + 1) % nu], q[i + 1, j], q[i + 1, (j + 1) % nu]
                t += [(a_, b_, c_), (b_, d_, c_)]
        ang = np.degrees(np.arccos(np.clip(-d[:, 2], -1, 1)))
        col = np.where(ang[:, None] < 10, hexc(0x0b0d10), np.where(ang[:, None] < 24, hexc(0x5a86a6) * (0.75 + 0.35 * np.sin(np.arctan2(d[:, 1], d[:, 0]) * 14)[:, None] ** 2), hexc(0xe9e4dc)))
        col = np.where((ang > 21)[:, None] & (ang < 25)[:, None], hexc(0x2c4456), col)
        col = col * np.where(d[:, 1:2] > 0.25, 0.62, 1)  # the upper lid's shadow
        eyes.append(Part(ctr + d * r * 0.985, np.array(t), np.eye(len(BONES))[np.full(len(d), ID['head'])], d, np.c_[col, np.zeros(len(d))]))
        if s == 'R':
            eye = ctr

    # --- hair: the scalp, lifted off in layers when it is drawn
    head_t = allt[(v[allt][:, :, 1].min(1) > eye[1] - 0.10) & (g['head'] + neck > 0.9)[allt].all(1)]

    def hairline(z):
        """Height above the eyes from which hair grows, by how far back a point is."""
        return np.interp(z, [-0.135, -0.118, -0.095, -0.075, -0.055, -0.035, -0.02, 0.0, 0.02, 0.05, 0.08],
                         [0.073, 0.071, 0.060, 0.044, 0.022, -0.012, 0.012, 0.028, 0.004, -0.045, -0.062])

    def grows(p):
        h = p[..., 1] - eye[1] - hairline(p[..., 2])
        ear = np.exp(-(((np.abs(p[..., 0]) - 0.088) / 0.02) ** 2 + ((p[..., 1] - eye[1] + 0.02) / 0.03) ** 2 + ((p[..., 2] + 0.0) / 0.03) ** 2))
        return smooth(-0.005, 0.013, h - ear * 0.05) * (p[..., 1] > eye[1] - 0.09)
    hv, ht, _ = subdivide(v, head_t)
    hv, ht, _ = subdivide(hv, ht)
    m = grows(hv)
    ht = ht[(m[ht] > 0.02).any(1)]
    used, ht = np.unique(ht, return_inverse=True)
    hv, ht, m = hv[used], ht.reshape(-1, 3), m[used]
    hn = normals(hv, ht)
    top = smooth(eye[1] + 0.03, eye[1] + 0.10, hv[:, 1])
    front = smooth(0.0, -0.1, hv[:, 2])
    length = (0.007 + top * (0.017 + 0.009 * front)) * smooth(0, 0.8, m)
    clump = skin.noise(hv, 0.022, 4) * 0.5 + skin.noise(hv, 0.05, 6) * 0.5
    length *= 1 + 0.28 * clump * top
    under = hv[:, 1] - eye[1] - band_height(np.arctan2(hv[:, 0], -hv[:, 2] - 0.03))
    length *= 1 - 0.92 * smooth(0.024, 0.012, np.abs(under))  # pressed flat by the headband
    hair = Part(hv, ht, np.eye(len(BONES))[np.full(len(hv), ID['head'])], hn,
                np.c_[np.ones((len(hv), 3)) * np.clip(length / 0.04, 0, 1)[:, None], m])

    # --- cloth
    tree = cKDTree(v[np.unique(allt)])
    ids = np.unique(allt)

    def cloth_weights(x, t, rounds):
        near = ids[tree.query(x, k=3)[1]]
        gg = {k: smoothg[k][near].mean(1) for k in regions}
        gg['trunk'] = gg['trunk'] + gg['neck'] + gg['head']
        gg['neck'] = gg['head'] = np.zeros(len(x))
        return soften(gg, t, len(x), rounds)
    gs = cloth_weights(shirt, tt, 14)
    # all round its seam the sleeve goes with the arm, under it as well as over it
    off = np.abs(shirt) * [1, 0, 0] + shirt * [0, 1, 1] - S
    along = off @ ARM
    away = np.linalg.norm(off - along[:, None] * ARM, axis=1)
    sleeve = smooth(0.035, 0.085, along) * smooth(0.11, 0.09, away)
    gs = {k: x * (1 - sleeve) + (sleeve if k == 'arm' else 0) for k, x in gs.items()}
    gs = soften(gs, tt, len(shirt), 3)
    gs['trunk'] = gs['trunk'] + gs['leg']  # the shirt's skirt hangs from the hips ...
    gs['leg'] = gs['leg'] * 0
    ws = weigh(shirt, gs)
    for s in 'RL':  # the web under the arm follows its swing, not its twist
        for bone in ('armMid', 'arm'):
            twist = ws[:, ID[bone + s]] * smooth(0.085, 0.11, away)
            ws[:, ID[bone + s]] -= twist
            ws[:, ID['arm0' + s]] += twist
    along = garments.along_arm(shirt)
    arm = gs['arm']
    white, body_c = hexc(0xe9ebee), np.array([0.97, 0.97, 0.97])
    fold = garments.hollow(shirt, tt)
    col = np.tile([*body_c, 1.0], (len(shirt), 1))
    edge_ = lambda d: np.clip(0.5 + d / 0.06, 0.02, 1)  # a distance in metres as 0..1, the edge at 0.5
    band = np.where((np.abs(shirt[:, 0]) > S[0]) & (arm > 0.4), along - garments.SLEEVE + 0.017, -1)
    seams = np.stack([edge_(band), np.full(len(shirt), 0.02)], 1)
    drape = np.maximum(smooth(S[1] - 0.2, garments.HEM, shirt[:, 1]) * (1 - arm), 0.45 * arm * smooth(0.05, garments.SLEEVE, along))
    # it stands off a little at the hem, in front most of all
    shirt = shirt + normals(shirt, tt) * (0.007 * smooth(H[1] + 0.06, garments.HEM, shirt[:, 1]) * (0.4 + 0.6 * smooth(0.05, -0.02, shirt[:, 2])))[:, None]
    top_ = Part(shirt, tt, ws, color=col, uv=seams, drape=drape)
    top_.fold = fold

    gp = cloth_weights(shorts, ts, 8)
    hy = H[1]
    low = smooth(0.06, -0.07, shorts[:, 1] - hy)
    mid = (1 - smooth(0.0, 0.05, np.abs(shorts[:, 0]))) * smooth(hy - 0.17, hy - 0.07, shorts[:, 1])
    low = low * (1 - mid)
    gp = {k: np.zeros(len(shorts)) for k in regions}
    gp['leg'], gp['trunk'] = low, 1 - low
    wp = weigh(shorts, gp)
    # the hem of the shirt lies on the shorts and goes where they go, a little evened out
    d, near = cKDTree(shorts).query(shirt, k=6)
    lap = np.einsum('ijk,ij->ik', wp[near], 1 / (d + 0.004))
    lap /= lap.sum(1, keepdims=True)
    for s in 'RL':  # ... most of the way: a thigh lifted high slips out from under it
        for bone in ('thigh0', 'thigh'):
            lap[:, ID['hipHalf' + s]] += lap[:, ID[bone + s]] * 0.55
            lap[:, ID[bone + s]] *= 0.45
    A = smoothing(len(shirt), edges_of(tt))
    for _ in range(40):
        lap = 0.4 * lap + 0.6 * (A @ lap)
    lift = smooth(H[1] + 0.12, H[1] + 0.02, shirt[:, 1]) * (1 - gs['arm'])
    lift = (lift * (0.3 + 0.7 * smooth(0.06, -0.01, shirt[:, 2])))[:, None]  # (behind, it hangs free)
    ws[:] = ws * (1 - lift) + lap * lift
    col = np.tile([*hexc(0x1b2231), 0.0], (len(shorts), 1))
    out_ = np.abs(shorts[:, 0]) - H[0]
    stripe = np.minimum.reduce([out_ - 0.03, 0.016 - np.abs(shorts[:, 2] - 0.004)])
    seams = np.stack([edge_(garments.LEG_END + 0.011 - shorts[:, 1]), edge_(stripe)], 1)
    pants = Part(shorts, ts, wp, color=col, uv=seams, drape=0.5 * smooth(hy, garments.LEG_END, shorts[:, 1]))
    pants.fold = garments.hollow(shorts, ts)
    # under the shirt there is only as much of the shorts as a glance below its hem can meet
    pants.pos = pants.pos - pants.nrm * 0.013 * smooth(garments.HEM - 0.05, garments.HEM - 0.01, shorts[:, 1])[:, None]
    pants.tris = ts[shorts[ts][:, :, 1].min(1) < garments.HEM + 0.06]

    # the collar: a rib round the rim of the neck
    e = np.sort(np.concatenate([tt[:, [0, 1]], tt[:, [1, 2]], tt[:, [2, 0]]]), 1)
    uq, ct = np.unique(e, axis=0, return_counts=True)
    rim = np.unique(uq[ct == 1])
    rim = rim[garments.off_neck(shirt[rim]) < 0.1]
    an = np.arctan2(shirt[rim, 0], -shirt[rim, 2] - 0.0)
    order = np.argsort(an)
    N = 56
    aa = np.linspace(-np.pi, np.pi, N, endpoint=False)
    ring = np.stack([np.interp(aa, an[order], shirt[rim[order], c_], period=2 * np.pi) for c_ in range(3)], 1)
    for _ in range(2):
        ring = 0.5 * ring + 0.25 * (np.roll(ring, 1, 0) + np.roll(ring, -1, 0))
    mid_ = ring.mean(0)
    K = 8
    out_d = ring - mid_
    out_d[:, 1] = 0
    out_d /= np.linalg.norm(out_d, axis=1, keepdims=True)
    upv = np.array([0, 1.0, 0])
    cp, ct_ = [], []
    for j in range(K):
        q = j / K * 2 * np.pi
        cp.append(ring + out_d * (np.cos(q) * 0.0042 - 0.001) + upv * (np.sin(q) * 0.0095 + 0.004) - out_d * np.sin(q) * 0.004)
    cp = np.stack(cp, 1).reshape(-1, 3)
    for i in range(N):
        for j in range(K):
            a_, b_ = i * K + j, i * K + (j + 1) % K
            c_, d_ = ((i + 1) % N) * K + j, ((i + 1) % N) * K + (j + 1) % K
            ct_ += [(a_, c_, b_), (b_, c_, d_)]
    ct_ = np.array(ct_)
    if (normals(cp, ct_) * np.repeat(out_d, K, 0))[::K].sum() < 0:
        ct_ = ct_[:, ::-1]
    cw = ws[cKDTree(shirt).query(cp)[1]]
    collar = Part(cp, ct_, cw, color=np.tile([*white, 0], (len(cp), 1)))

    # socks: the lower leg, a little thicker, with ribs at the top
    sock_sel = (v[allt][:, :, 1].max(1) < SOCK_TOP + 0.02) & (v[allt][:, :, 1].min(1) > ANKLE[1] - 0.03)
    sv, st, _ = subdivide(v, allt[sock_sel])
    used, st = np.unique(st, return_inverse=True)
    sv, st = garments.clip(sv[used].copy(), st.reshape(-1, 3), lambda p: p[:, 1] - SOCK_TOP)
    sn = normals(sv, st)
    cuff = smooth(SOCK_TOP - 0.045, SOCK_TOP - 0.03, sv[:, 1])
    sv = sv + sn * (0.0042 + 0.0016 * cuff)[:, None]
    zero = {k: np.zeros(len(sv)) for k in regions}
    zero['leg'] = np.ones(len(sv))
    rib = 1 - 0.1 * cuff * (np.sin(np.arctan2(sv[:, 2], np.abs(sv[:, 0]) - H[0]) * 30) > 0.3)
    col = np.c_[hexc(0xeceef0) * rib[:, None], np.zeros(len(sv))]
    socks = Part(sv, st, weigh(sv, zero), color=col)

    made = json.loads(subprocess.run(['node', HERE / 'parts.mjs'], capture_output=True, text=True, check=True).stdout)
    matte, gloss = from_json(made['matte']), from_json(made['gloss'])

    # --- a white headband over the hair line
    hb = head_ring(hv, hn, length, eye)

    # --- light and shade of the standing figure
    blockers = np.concatenate([shirt, shorts, sv, cp, matte.pos[matte.w[:, ID['racket']] < 0.5]] + [subdivide(q.pos, q.tris)[0] for q in parts if q is not parts[2]])
    skinp = Part.join(parts)
    vis = sky_light(skinp.pos + skinp.nrm * 0.004, skinp.nrm, blockers)
    head_like = skinp.w[:, ID['head']] + 0.7 * skinp.w[:, ID['neck']]
    hands = skinp.w[:, [ID['handR'], ID['handL'], ID['openL']]].sum(1)
    amount = np.clip(0.95 * head_like + 0.8 * hands + 0.35, 0, 0.95)  # limbs move out of each other's shade
    shade = 1 - amount * (1 - np.clip(vis * 1.12, 0, 1)) * 0.75
    A = smoothing(len(skinp.pos), edges_of(skinp.tris))
    shade = 0.5 * shade + 0.5 * (A @ shade)
    for q in (top_, pants):
        vis = sky_light(q.pos + q.nrm * 0.004, q.nrm, blockers)
        q.color[:, :3] *= (q.fold * (0.62 + 0.38 * np.clip(vis * 1.15, 0, 1)))[:, None]
    top_.thinned(11000, 2600)
    pants.thinned(4200, 900)
    matte.thinned(7600, 1500)
    for q, few in ((collar, 220), (socks, 420), (hb, 260), (gloss, 700), *((e, 120) for e in eyes)):
        q.thinned(len(q.tris), few)
    fabric = Part.join([top_, pants, collar, socks, hb, matte, *eyes])

    edge = np.sort(np.concatenate([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]]), 1)
    uq, ct = np.unique(edge, axis=0, return_counts=True)
    lid = np.unique(uq[ct == 1])
    lid = v[lid]
    lips = lid[(lid[:, 1] < eye[1] - 0.05) & (np.abs(lid[:, 0]) < 0.035) & (lid[:, 2] < -0.05)]
    lid = lid[(np.linalg.norm(np.abs(lid) * [1, 0, 0] + lid * [0, 1, 1] - eye, axis=1) < 0.03)]
    marks = {'eye': eye, 'mouth': (base_joint(posed, 'oris06') + base_joint(posed, 'oris05', 'tail')) / 2, 'rim': lid, 'lips': lips, 'scalp': lambda p: grows(p) * (p[..., 1] > 1.55)}
    # (both hands that hold the racket share the right hand's place in the layout: painted once)
    first = skinp.tris[: sum(len(q.tris) for q in parts[:2])]
    last = skinp.tris[-len(parts[3].tris):]
    img = skin.paint(skinp.uv, np.concatenate([first, last]), np.concatenate([q.pos for q in parts]), shade, marks)
    img.save(OUT / 'skin.webp', quality=88, method=6)
    face = skinp.w[:, ID['head']] * (skinp.pos[:, 2] < 0.0)
    fingers = skinp.w[:, [ID['handR'], ID['handL'], ID['openL']]].sum(1)
    # (along the seams of the picture every vertex is there twice: they stay)
    _, back, count = np.unique(skinp.pos.round(6), axis=0, return_inverse=True, return_counts=True)
    skinp.thinned(15000, 4200, weight=1 + 9 * face + 2 * fingers, locked=count[back.ravel()] > 1)
    hair.thinned(2400, 800)
    write(OUT / 'figure.bin', {'skin': skinp, 'fabric': fabric, 'gloss': gloss, 'hair': hair})


def base_joint(posed, bone, end='head'):
    b = posed.base
    return posed.v[b.skel['joints'][b.skel['bones'][bone][end]]].mean(0)


def band_height(q):
    """Of the headband's middle above the eyes, by the angle round the head (0 = the forehead)."""
    return 0.064 - 0.024 * (1 - np.cos(q)) / 2


def head_ring(hv, hn, length, eye):
    """A towelling band round the head, just above the hair line and the ears."""
    N, W = 72, 9
    a = np.linspace(-np.pi, np.pi, N, endpoint=False)
    tree = cKDTree(hv)
    c = np.array([0, 0, -0.03])
    rows = []
    for i, t in enumerate(np.linspace(-1, 1, W)):
        r = np.zeros(N)
        y = np.array([eye[1] + band_height(q) + t * 0.0165 for q in a])
        for k, q in enumerate(a):
            d = np.array([np.sin(q), 0, -np.cos(q)])
            s = np.arange(0.05, 0.13, 0.0015)
            p = c + d * s[:, None] + [0, y[k], 0]
            r[k] = s[np.argmin(tree.query(p)[0])]
        r = np.convolve(np.r_[r[-4:], r, r[:4]], np.ones(9) / 9, 'valid')
        r = r + 0.0068 + 0.0032 * np.sqrt(max(0, 1 - t * t))
        rows.append(np.stack([np.sin(a) * r, y, c[2] - np.cos(a) * r], 1))
    p = np.stack(rows, 1).reshape(-1, 3)
    t = []
    for i in range(N):
        for j in range(W - 1):
            a_, b_ = i * W + j, i * W + j + 1
            c_, d_ = ((i + 1) % N) * W + j, ((i + 1) % N) * W + j + 1
            t += [(a_, b_, c_), (b_, d_, c_)]
    t = np.array(t)
    n = normals(p, t)
    if (n * (p - [0, eye[1] + 0.05, -0.03])).sum() < 0:
        t = t[:, ::-1]
    col = np.tile([*hexc(0xeceef0), 0], (len(p), 1))
    return Part(p, t, np.eye(len(BONES))[np.full(len(p), ID['head'])], color=col)


# ------------------------------------------------------------------- file
def write(path, parts):
    """Little endian, 28 bytes a vertex: position and drape (4 x int16, 1/16384), normal (4 x int8), colour (4 x uint8,
    sqrt of the linear value), uv (2 x uint16), bones (4 x uint8), weights (4 x uint8). Then uint16/32 indices: of all
    triangles, and after them of the few that do from afar."""
    head, blobs, at = {}, [], 0

    def add(a):
        nonlocal at
        b = a.tobytes()
        b += bytes(-len(b) % 4)
        blobs.append(b)
        start, at = at, at + len(b)
        return start
    for name, p in parts.items():
        n = len(p.pos)
        order = np.argsort(-p.w, 1)[:, :5]
        w = np.take_along_axis(p.w, order, 1)
        w = np.maximum(w[:, :4] - w[:, 4:], 1e-6)  # four bones at most, and none of them drops out at a jump
        order = order[:, :4]
        w = w / w.sum(1, keepdims=True)
        q = np.floor(w * 255 + 0.5).astype(int)
        q[:, 0] += 255 - q.sum(1)
        nrm = p.nrm / np.maximum(np.linalg.norm(p.nrm, axis=1, keepdims=True), 1e-9)
        wide = n > 65535
        head[name] = {
            'vertices': n, 'indices': int(p.tris.size), 'wide': wide,
            'position': add(np.c_[p.pos, p.drape].__mul__(16384).round().astype('<i2')),
            'normal': add((np.c_[nrm, np.zeros(n)] * 127).round().astype('i1')),
            'color': add((np.sqrt(np.clip(p.color, 0, 1)) * 255).round().astype('u1')),
            'uv': add((np.clip(p.uv, 0, 1) * 65535).round().astype('<u2')),
            'bone': add(order.astype('u1')), 'weight': add(q.astype('u1')),
            'coarse': int(p.coarse.size), 'index': add(np.concatenate([p.tris, p.coarse]).astype('<u4' if wide else '<u2')),
        }
        print(f'{name}: {n} vertices, {len(p.tris)} triangles, {len(p.coarse)} from afar')
    text = json.dumps(head, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    path.write_bytes(len(text).to_bytes(4, 'little') + text + b''.join(blobs))
    print(f'{path.name}: {path.stat().st_size / 1024:.0f} KB')


if __name__ == '__main__':
    main(sys.argv[1])
