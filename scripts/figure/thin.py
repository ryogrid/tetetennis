"""Thins a mesh out by collapsing edges (quadric error metrics): each vertex that stays is one of the old
ones, so all that is stored with it stays true and coarser versions can share one set of vertices."""
import heapq

import numpy as np


def quadrics(v, tris, borders, hold=10.0):
    """Per vertex the ten numbers of its quadric; `borders` are edges to be kept in place."""
    n = np.cross(v[tris[:, 1]] - v[tris[:, 0]], v[tris[:, 2]] - v[tris[:, 0]])
    area = np.linalg.norm(n, axis=1)
    n = n / np.maximum(area, 1e-14)[:, None]
    Q = np.zeros((len(v), 10))

    def add(at, normal, point, w):
        p = np.c_[normal, -(normal * point).sum(1)]
        i, j = np.triu_indices(4)
        np.add.at(Q, at, p[:, i] * p[:, j] * w[:, None])
    for k in range(3):
        add(tris[:, k], n, v[tris[:, 0]], area)
    if len(borders):
        a, b, t = borders.T
        d = v[b] - v[a]
        side = np.cross(d, n[t])
        side /= np.maximum(np.linalg.norm(side, axis=1), 1e-14)[:, None]
        for at in (a, b):
            add(at, side, v[a], (d * d).sum(1) * hold)
    return Q


def borders_of(tris, kind=None):
    """Edges with one triangle, or between triangles of two kinds: [a, b, triangle]."""
    e = np.concatenate([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]])
    t = np.tile(np.arange(len(tris)), 3)
    key = np.sort(e, 1)
    order = np.lexsort((key[:, 1], key[:, 0]))
    key, t = key[order], t[order]
    same = np.all(key[1:] == key[:-1], 1)
    pair = np.zeros(len(key), bool)
    alike = np.ones(len(same), bool) if kind is None else kind[t[1:]] == kind[t[:-1]]
    pair[1:] |= same & alike
    pair[:-1] |= same & alike
    return np.c_[key[~pair], t[~pair]]


def thin(v, tris, goals, kind=None, weight=None, extra=None, locked=None):
    """Triangles for each of `goals` (falling numbers of them) over the same vertices, as [(tris, kind)].
    `weight` per vertex: where detail matters; `extra` per vertex: what must not jump (colours, seams);
    `locked`: vertices that stay whatever it costs."""
    kind = np.zeros(len(tris), int) if kind is None else kind
    Q = quadrics(v, tris, borders_of(tris, kind))
    if weight is not None:
        Q *= weight[:, None]
    Q = [tuple(q) for q in Q.tolist()]
    P = [tuple(p) for p in v.tolist()]
    X = None if extra is None else [tuple(x) for x in extra.tolist()]
    stay = [False] * len(v) if locked is None else locked.tolist()
    T = tris.tolist()
    faces = [set() for _ in range(len(v))]
    near = [set() for _ in range(len(v))]
    for i, (a, b, c) in enumerate(T):
        for x in (a, b, c):
            faces[x].add(i)
        near[a] |= {b, c}
        near[b] |= {a, c}
        near[c] |= {a, b}
    stamp = [0] * len(v)
    dead = [False] * len(T)
    alive = len(T)
    heap = []

    def at(q, p):
        x, y, z = p
        return (q[0] * x * x + 2 * q[1] * x * y + 2 * q[2] * x * z + 2 * q[3] * x + q[4] * y * y + 2 * q[5] * y * z
                + 2 * q[6] * y + q[7] * z * z + 2 * q[8] * z + q[9])

    def push(a, b):
        if stay[a] and stay[b]:
            return
        q = tuple(s + t for s, t in zip(Q[a], Q[b]))
        pa, pb = P[a], P[b]
        far = (pa[0] - pb[0]) ** 2 + (pa[1] - pb[1]) ** 2 + (pa[2] - pb[2]) ** 2
        jump = far * 1e-7 if X is None else far * (1e-7 + 0.012 * sum((s - t) ** 2 for s, t in zip(X[a], X[b])) * far ** 0.5)
        ea = at(q, pa) if not stay[b] else 1e9
        eb = at(q, pb) if not stay[a] else 1e9
        if ea <= eb:
            heapq.heappush(heap, (ea + jump, a, b, stamp[a], stamp[b]))
        else:
            heapq.heappush(heap, (eb + jump, b, a, stamp[b], stamp[a]))
    for a in range(len(v)):
        for b in near[a]:
            if a < b:
                push(a, b)

    def normal(p, q, r):
        ux, uy, uz = q[0] - p[0], q[1] - p[1], q[2] - p[2]
        vx, vy, vz = r[0] - p[0], r[1] - p[1], r[2] - p[2]
        return uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx
    out = []
    for goal in goals:
        while alive > goal and heap:
            _, a, b, sa, sb = heapq.heappop(heap)  # b goes, a stays where it is
            if stamp[a] != sa or stamp[b] != sb or not faces[b]:
                continue
            shared = faces[a] & faces[b]
            if len(near[a] & near[b]) > len(shared):  # would fold the sheet onto itself
                continue
            turned = False
            for f in faces[b] - shared:
                old = [P[i] for i in T[f]]
                new = [P[a] if i == b else P[i] for i in T[f]]
                m, k = normal(*old), normal(*new)
                dot = m[0] * k[0] + m[1] * k[1] + m[2] * k[2]
                if dot <= 0.25 * ((m[0] ** 2 + m[1] ** 2 + m[2] ** 2) * (k[0] ** 2 + k[1] ** 2 + k[2] ** 2)) ** 0.5:
                    turned = True
                    break
            if turned:
                continue
            Q[a] = tuple(s + t for s, t in zip(Q[a], Q[b]))
            for f in shared:
                dead[f] = True
                alive -= 1
                for i in T[f]:
                    faces[i].discard(f)
            for f in faces[b]:
                T[f] = [a if i == b else i for i in T[f]]
                faces[a].add(f)
            faces[b] = set()
            for i in near[b]:
                near[i].discard(b)
                if i != a:
                    near[i].add(a)
                    near[a].add(i)
            near[b] = set()
            stamp[a] += 1
            stamp[b] += 1
            for i in near[a]:
                push(a, i)
        keep = [i for i, d in enumerate(dead) if not d]
        out.append((np.array([T[i] for i in keep]), kind[keep]))
    return out
