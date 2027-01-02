"""Sews a loose shirt and shorts from the clothes helper of the base mesh and lets them hang on the body."""
import numpy as np
from scipy import sparse
from scipy.sparse.linalg import splu
from scipy.spatial import cKDTree


def subdivide(v, tris):
    """Every triangle into four; also returns, for each new vertex, the two it lies between."""
    e = np.sort(np.concatenate([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]]), 1)
    uniq, inv = np.unique(e, axis=0, return_inverse=True)
    inv = inv.reshape(3, -1) + len(v)
    a, b, c = tris.T
    ab, bc, ca = inv
    t = np.concatenate([np.stack(x, 1) for x in ((a, ab, ca), (b, bc, ab), (c, ca, bc), (ab, bc, ca))])
    return np.concatenate([v, v[uniq].mean(1)]), t, uniq


def normals(v, tris):
    n = np.cross(v[tris[:, 1]] - v[tris[:, 0]], v[tris[:, 2]] - v[tris[:, 0]])
    out = np.zeros_like(v)
    for k in range(3):
        for c in range(3):
            out[:, c] += np.bincount(tris[:, k], n[:, c], len(v))
    return out / np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-12)


def edges_of(tris):
    e = np.sort(np.concatenate([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]]), 1)
    return np.unique(e, axis=0)


def bends_of(tris):
    """Pairs of vertices across an inner edge: held loosely, they keep the cloth from creasing like paper."""
    e = np.concatenate([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]])
    far = np.concatenate([tris[:, 2], tris[:, 0], tris[:, 1]])
    key = np.sort(e, 1)
    order = np.lexsort((key[:, 1], key[:, 0]))
    key, far = key[order], far[order]
    same = np.all(key[1:] == key[:-1], 1)
    return np.stack([far[:-1][same], far[1:][same]], 1)


def smoothing(n, edges):
    a = sparse.coo_matrix((np.ones(len(edges)), edges.T), (n, n))
    a = (a + a.T).tocsr()
    return sparse.diags(1 / np.maximum(np.asarray(a.sum(1)).ravel(), 1)) @ a


class Body:
    """What the cloth rests on: points with normals, dense enough to stand for the skin."""

    def __init__(self, parts):
        self.p = np.concatenate([p for p, _ in parts])
        self.n = np.concatenate([n for _, n in parts])
        self.tree = cKDTree(self.p)

    def push(self, x, gap):
        _, i = self.tree.query(x, k=4)
        d = np.einsum('ijk,ijk->ij', x[:, None] - self.p[i], self.n[i]).mean(1)
        n = self.n[i].mean(1)
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        return x + n * np.maximum(0, gap - d)[:, None], d < gap * 1.3


def hang(pattern, tris, body, pin, gap=0.004, steps=90, rounds=8, tight=1.0, fold=0.08, squash=0.6, extra=None, gravity=3.0):
    """Projective dynamics: `pattern` gives the cut (edge lengths) and the start, `pin` 0..1 holds vertices."""
    n = len(pattern)
    e, b = edges_of(tris), bends_of(tris)
    both = np.concatenate([e, b])
    k = len(both)
    rest = np.linalg.norm(pattern[both[:, 0]] - pattern[both[:, 1]], axis=1)
    w = np.concatenate([np.full(len(e), tight), np.full(len(b), fold)]) * 1e6
    inc = sparse.coo_matrix((np.concatenate([np.ones(k), -np.ones(k)]), (both.T.ravel(), np.tile(np.arange(k), 2))), (n, k)).tocsr()
    dt = 1 / 60
    hold = pin * 1e8
    solve = splu((sparse.diags(1 / dt ** 2 + hold) + inc @ sparse.diags(w) @ inc.T).tocsc()).solve
    x, old = pattern.copy(), pattern.copy()
    for s in range(steps):
        v = (x - old) * (0.97 if s < steps * 0.6 else 0.85)
        old = x.copy()
        want = x + v + np.array([0, -gravity, 0]) * dt * dt
        x = want.copy()
        for _ in range(rounds):
            d = x[both[:, 0]] - x[both[:, 1]]
            l = np.maximum(np.linalg.norm(d, axis=1), 1e-9)
            to = np.where(l < rest, l + (rest - l) * squash, rest)
            x = solve(want / dt ** 2 + hold[:, None] * pattern + inc @ (d * (w * to / l)[:, None]))
        x, touch = body.push(x, gap)
        if extra is not None:
            x = extra(x)
        x = np.where(touch[:, None], old + (x - old) * 0.5, x)  # skin and cloth rub
        x, _ = body.push(x, gap * 0.8)
    return x
