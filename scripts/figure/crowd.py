#!/usr/bin/env python3
"""Builds the spectators: src/court/people.js, from the same base mesh as the players (see build.py).

    python3 scripts/figure/crowd.py path/to/makehuman

The figure sits, or is down on one knee, and is thinned out to a few hundred triangles.
"""
import base64
import json
import sys

import numpy as np

import mh
from build import ARM, HERE, L, REGIONS, S, shares
from cloth import normals
from mh import rot_between
from pose import BIND, M, Posed, smooth
from thin import thin

OUT = HERE.parent.parent / 'src' / 'court' / 'people.js'
SIZE = 0.95  # of the athlete
SHIRT, SKIN, HAIR, TROUSERS, SHOE = 0, 1, 2, 3, 5  # as crowd.js knows them
H, K, A = BIND['thighR'][0], BIND['kneeR'][0], BIND['footR'][0]


def turned(d0, d1):
    return rot_between(np.asarray(d0, float), np.asarray(d1, float))


def pose(v, g, limbs):
    """limbs: for each side the directions of upper arm, forearm, thigh and shin (right side; x outwards)."""
    out = v * (g['trunk'] + g['neck'] + g['head'] + g['clav'])[:, None]
    for side, sx in (('R', 1), ('L', -1)):
        f = np.array([sx, 1, 1])
        on = smooth(-0.01, 0.01, v[:, 0] * sx)
        d = [np.asarray(x, float) / np.linalg.norm(x) * f for x in limbs[side]]
        arm0 = np.array([ARM[0], ARM[1], ARM[2]]) * f
        sh, el = S * f, (S + ARM * L) * f
        t = (v - sh) @ arm0
        R1, R2 = turned(arm0, d[0]), turned(arm0, d[1])
        up = (v - sh) @ R1.T + sh
        fore = (v - el) @ R2.T + (sh + R1 @ (el - sh))
        e = smooth(L - 0.05, L + 0.05, t)[:, None]
        top = smooth(-0.05, 0.05, t)[:, None]
        out += ((up * (1 - e) + fore * e) * top + v * (1 - top)) * (g['arm'] * on)[:, None]
        hip, knee = H * f, K * f
        R1, R2 = turned([0, -1, 0], d[2]), turned([0, -1, 0], d[3])
        up = (v - hip) @ R1.T + hip
        shin = (v - knee) @ R2.T + (hip + R1 @ (knee - hip))
        foot = v - A * f + (hip + R1 @ (knee - hip) + R2 @ ((A - K) * f))  # flat on the floor
        foot = np.where(d[3][2] * np.ones((len(v), 1)) > 0.5, shin, foot)
        t = H[1] - v[:, 1]
        e = smooth(M['thighLen'] - 0.06, M['thighLen'] + 0.06, t)[:, None]
        a = smooth(A[1] + 0.09, A[1] + 0.03, v[:, 1])[:, None]
        out += (up * (1 - e) + (shin * (1 - a) + foot * a) * e) * (g['leg'] * on)[:, None]
    return out


def main(root):
    base = mh.load(root)
    posed = Posed(base)
    g, hand, soft, tris = shares(posed)
    v = posed.v
    total = sum(soft[k] for k in REGIONS)
    soft = {k: soft[k] / total for k in REGIONS}
    relaxed = posed.bent('L', np.full((5, 3), 0.42), thumb=(0.2, 0))  # nothing in the hands
    moved = relaxed - base.v
    idx = np.flatnonzero(hand['L'] > 0.5)
    F, *_ = np.linalg.lstsq(np.c_[base.v[idx], np.ones(len(idx))], v[idx], rcond=None)
    v = v + moved @ F[:3]
    fingers = np.maximum(hand['R'], hand['L'])
    c = v[tris].mean(1)
    part = lambda w: w[tris].mean(1)
    t = (np.abs(c) * [1, 0, 0] + c * [0, 1, 1] - S) @ ARM
    EY = M['headCenterY'] + 0.006
    head = part(soft['head']) + part(soft['neck'])
    limb = part(soft['arm'])
    kind = np.full(len(tris), SHIRT)
    kind[(head > 0.5) & (c[:, 1] > M['shoulderHeight'] + 0.03)] = SKIN
    kind[(limb > 0.5) & (t > L * 0.72)] = SKIN
    kind[c[:, 1] < H[1] + 0.02] = TROUSERS
    kind[(c[:, 1] < A[1] + 0.07)] = SHOE
    kind[(limb > 0.5) & (kind == TROUSERS)] = SKIN
    line = np.interp(c[:, 2], [-0.135, -0.095, -0.055, -0.02, 0.02, 0.06], [0.073, 0.06, 0.022, 0.0, -0.01, -0.06])
    grown = (head > 0.5) & (c[:, 1] - EY > line)
    kind[grown] = HAIR
    inside = (c[:, 1] < 1.65) & (c[:, 1] > 1.598) & (np.abs(c[:, 0]) < 0.03) & (c[:, 2] > -0.118) & (c[:, 2] < -0.05)
    tris, kind = tris[~inside], kind[~inside]

    # clothes hang off the body, hair stands on it
    n = normals(v, tris)
    thick = np.zeros(len(v))
    for k, d in ((TROUSERS, 0.016), (SHIRT, 0.017), (SHOE, 0.014), (HAIR, 0.019)):
        at = np.zeros(len(v))
        np.add.at(at, tris[kind == k].ravel(), 1)
        al = np.zeros(len(v))
        np.add.at(al, tris.ravel(), 1)
        thick += d * at / np.maximum(al, 1)
    belly = smooth(1.35, 1.1, v[:, 1]) * smooth(0.9, 1.0, v[:, 1]) * (soft['trunk'] > 0.5)
    v = v + n * (thick + belly * 0.014)[:, None]

    lap = ((0.20, -0.93, -0.22), (-0.48, -0.20, -0.86))
    sit = {'R': (*lap, (0.10, -0.04, -1), (0.02, -1, 0.34)), 'L': (*lap, (0.13, -0.02, -1), (0.05, -1, 0.16))}
    kneel = {'R': (*lap, (0.06, 0.02, -1), (0, -1, 0.05)), 'L': (*lap, (0.10, -0.97, -0.2), (0, -0.08, 1))}
    out = {}
    for name, how, goal, seat in (('near', sit, 560, 0.09), ('far', sit, 126, 0.09), ('kid', kneel, 560, 0)):
        p = pose(v, soft, how)
        p = (p - [0, H[1], 0]) * SIZE * [-1, 1, -1] + [0, seat, 0]
        w = np.ones(len(p))
        face = (soft['head'] > 0.5) & (v[:, 2] < -0.04)
        w = 1 + (soft['head'] > 0.4) * (2.5 if goal > 500 else 1.5) + face * (9 if goal > 500 else 0) + (fingers > 0.5) * (-0.55 if goal > 500 else -0.8)
        used = tris
        if seat:  # nobody sees what it sits on
            q = p[tris]
            m = np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0])
            under = (m[:, 1] / np.maximum(np.linalg.norm(m, axis=1), 1e-12) < -0.5) & (q[:, :, 1].mean(1) < 0.1) & (q[:, :, 1].mean(1) > -0.1) & (q[:, :, 2].max(1) < 0.3)
            used = tris[~under]
            kd = kind[~under]
        else:
            kd = kind
        [(t_, kd)] = thin(p, used, (goal,), kind=kd, weight=w)
        q = p
        nn = normals(q, t_)
        # a vertex on a border is there once for each side
        key = np.stack([t_.ravel(), np.repeat(kd, 3)], 1)
        uq, inv = np.unique(key, axis=0, return_inverse=True)
        vid = uq[:, 0]
        # which way a part moves with: the arm it is on, or the head
        src = np.array([np.argmin(((p - x) ** 2).sum(1)) for x in q[vid]])
        arm = (soft['arm'][src] > 0.35) * np.sign(q[vid][:, 0])
        nod = np.clip((soft['head'] + soft['neck'])[src], 0, 1) > 0.5
        out[name] = {
            'position': b64((q[vid] * 8192).round().astype('<i2')), 'normal': b64((nn[vid] * 127).round().astype('i1')),
            'part': b64(np.stack([uq[:, 1], arm, nod], 1).astype('i1')), 'index': b64(inv.reshape(-1).astype('<u2')),
        }
        print(f'{name}: {len(vid)} vertices, {len(t_)} triangles')
    to = lambda x: ((np.asarray(x) - [0, H[1], 0]) * SIZE * [-1, 1, -1] + [0, 0.09, 0]).round(4).tolist()
    marks = {'head': to([0, EY + 0.01, -0.02]), 'eye': to([0.031, EY, -0.118])}
    text = json.dumps({**out, 'marks': marks}, separators=(',', ':'))
    OUT.write_text("// The spectators' bodies, made by scripts/figure/crowd.py from the MakeHuman base mesh (CC0).\n"
                   f'export const PEOPLE = {text};\n')
    print(f'{OUT.name}: {OUT.stat().st_size / 1024:.0f} KB')


def b64(a):
    return base64.b64encode(a.tobytes()).decode()


if __name__ == '__main__':
    main(sys.argv[1])
