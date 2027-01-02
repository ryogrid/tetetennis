"""The cut of the shirt and the shorts."""
import numpy as np

from cloth import Body, edges_of, hang, normals, smoothing, subdivide
from pose import BIND, M, smooth

S, H = BIND['arm0R'][0], BIND['thighR'][0]
ARM = (BIND['elbowR'][0] - S) / M['upperArmLen']
SLEEVE = M['upperArmLen'] * 0.57
HEM = H[1] - 0.045
WAIST = H[1] + 0.105
LEG_END = H[1] - M['thighLen'] * 0.56
NECK = M['shoulderHeight'] + 0.022


def along_arm(p):
    q = p * [1, 1, 1]
    q[:, 0] = np.abs(q[:, 0])
    return (q - S) @ ARM


def off_neck(p):
    """Distance from the line up through the neck, which leans forward."""
    return np.hypot(p[:, 0], (p[:, 2] - 0.022 + (p[:, 1] - 1.45) * 0.42) * 0.94)


def clip(v, tris, f):
    """Keeps the part with f < 0: triangles are cut exactly along f = 0."""
    d = f(v)
    # a vertex next to the cut moves onto it, so that no slivers are left
    e = edges_of(tris)
    size = np.linalg.norm(v[e[:, 0]] - v[e[:, 1]], axis=1).mean()
    near = np.flatnonzero(np.abs(d) < size * 0.3)
    for _ in range(3):
        g = np.stack([(f(v[near] + np.eye(3)[c] * 1e-5) - f(v[near])) / 1e-5 for c in range(3)], 1)
        v[near] -= g * (f(v[near]) / np.maximum((g * g).sum(1), 1e-6))[:, None]
    d = f(v)
    d[near] = 0
    points, made, out = list(v), {}, []

    def cross(i, j):
        key = (min(i, j), max(i, j))
        if key not in made:
            made[key] = len(points)
            points.append(v[i] + (v[j] - v[i]) * (d[i] / (d[i] - d[j])))
        return made[key]
    for tri in tris:
        s = d[tri]
        if s.max() <= 0:
            if s.min() < 0:
                out.append(tri)
            continue
        if s.min() >= 0:
            continue
        poly = []
        for k in range(3):
            i, j = tri[k], tri[(k + 1) % 3]
            if d[i] <= 0:
                poly.append(i)
            if d[i] * d[j] < 0:
                poly.append(cross(i, j))
        out += [(poly[0], poly[k], poly[k + 1]) for k in range(1, len(poly) - 1)]
    used, t = np.unique(np.array(out), return_inverse=True)
    return np.array(points)[used], t.reshape(-1, 3)


def tights(posed):
    b = posed.base
    quads = np.array([[q for q, _ in f] for f, g in zip(b.faces, b.groups) if g == 'helper-tights'])
    used, quads = np.unique(quads, return_inverse=True)
    quads = quads.reshape(-1, 4)
    return posed.v[used], np.concatenate([quads[:, [0, 1, 2]], quads[:, [0, 2, 3]]])


def skin_points(posed, over=()):
    """The skin, with what is worn over it in its place where that is."""
    b = posed.base
    quads = np.array([[q for q, _ in f] for f, g in zip(b.faces, b.groups) if g == 'body'])
    t = np.concatenate([quads[:, [0, 1, 2]], quads[:, [0, 2, 3]]])
    v, t, _ = subdivide(posed.v, t)
    used, t = np.unique(t, return_inverse=True)
    v, t = v[used], t.reshape(-1, 3)
    n = normals(v, t)
    if over:
        bare = (v[:, 1] > WAIST) | (v[:, 1] < LEG_END)
        v, n = v[bare], n[bare]
    return Body([(v, n), *over])


def wavy(v, seed, size, amount):
    """A smooth random field: no two sides of a garment are cut or worn alike."""
    rnd = np.random.default_rng(seed)
    out = np.zeros(len(v))
    for _ in range(14):
        k = rnd.normal(0, 1 / size, 3)
        out += np.sin(v @ k + rnd.uniform(0, 6.28))
    return out / np.sqrt(7) * amount


def shorts(posed, body):
    v, t = tights(posed)
    v, t, _ = subdivide(v, t)
    cut = lambda p: np.maximum(p[:, 1] - WAIST, LEG_END - p[:, 1])
    v, t = clip(v, t, cut)
    v, t, _ = subdivide(v, t)
    n = normals(v, t)
    low = smooth(WAIST - 0.03, LEG_END + 0.06, v[:, 1])
    # the legs are wide tubes; between them there is room for little
    inner = smooth(0.03, -0.05, (np.abs(v[:, 0]) - H[0])) * smooth(H[1] - 0.03, H[1] - 0.1, v[:, 1])
    ease = 0.004 + 0.034 * low * (1 - 0.75 * inner) + wavy(v, 3, 0.05, 0.003) * low
    pattern = v + n * ease[:, None]
    pin = (v[:, 1] > WAIST - 0.012).astype(float)
    side = np.sign(v[:, 0])
    leg = v[:, 1] < H[1] - 0.085

    def apart(x):
        x[:, 0] = np.where(leg & (x[:, 0] * side < 0.004), 0.004 * side, x[:, 0])
        return x
    x = hang(pattern, t, body, pin, gap=0.004, steps=70, extra=apart)
    return settle(x, t, 2), t


def shirt(posed, body):
    v, t = tights(posed)
    v, t, _ = subdivide(v, t)

    def cut(p):
        sleeve = np.where(np.abs(p[:, 0]) > S[0], along_arm(p) - SLEEVE, -0.2)
        return np.maximum.reduce([sleeve, HEM - p[:, 1], np.minimum(p[:, 1] - S[1] - 0.022 - p[:, 2] * 0.5, 0.082 - off_neck(p))])
    v, t = clip(v, t, cut)
    v, t, _ = subdivide(v, t)
    n = normals(v, t)
    a = along_arm(v)
    arm = smooth(0.02, 0.09, a) * (np.abs(v[:, 0]) > S[0] * 0.8)
    y = v[:, 1]
    down = smooth(S[1] - 0.02, S[1] - 0.24, y)
    # the small of the back is hollow, the hem wide
    ease = 0.006 + down * (1 - arm) * (0.026 + 0.016 * smooth(H[1] + 0.3, H[1], y)) + arm * (0.008 + 0.009 * smooth(0.06, SLEEVE, a))
    ease = ease + wavy(v, 7, 0.07, 0.004) * np.maximum(down, arm)
    pattern = v + n * ease[:, None]
    pattern[:, 1] += (S[1] - y) * 0.06 * (1 - arm) * down * -1  # a little long
    pin = ((off_neck(v) < 0.092) & (y > S[1] + 0.005 + v[:, 2] * 0.5)).astype(float)
    for _ in range(3):
        pattern = np.where(pin[:, None] > 0, pattern, body.push(pattern, 0.011)[0])
    x = hang(pattern, t, body, pin, gap=0.0055, steps=90)
    x = settle(hang_free(x), t, 2)
    flat = settle(x, t, 25)  # where the pattern has its navel
    spot = np.exp(-((x[:, 0] / 0.05) ** 2 + ((y - 1.06) / 0.07) ** 2) * 1.5) * (x[:, 2] < 0)
    return even_hem(x + (flat - x) * np.minimum(1, spot * 1.6)[:, None], t, body), t


def even_hem(x, t, body):
    """Takes the small puckers out of the lower edge, and lets the cloth just above it follow."""
    e = np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), 1)
    e, count = np.unique(e, axis=0, return_counts=True)
    hem = e[(count == 1) & (x[e][:, :, 1].max(1) < H[1] + 0.05)]
    rim = np.unique(hem)
    along, all_ = smoothing(len(x), hem), smoothing(len(x), e)
    new = x.copy()
    for _ in range(150):
        new[rim] = 0.5 * new[rim] + 0.5 * (along @ new)[rim]
    near = smooth(0.07, 0.0, x[:, 1] - np.interp(x[:, 0], [-0.3, 0.3], [HEM, HEM]))
    near[rim] = 0
    for _ in range(25):
        new = new + (all_ @ new - new) * 0.7 * near[:, None]
    near[rim] = 1
    for _ in range(6):  # (what was drawn in goes out over the shorts again, evenly)
        out = body.push(new, 0.016)[0] - new
        for _ in range(8):
            out[rim] = 0.5 * out[rim] + 0.5 * (along @ out)[rim]
            out = 0.5 * out + 0.5 * (all_ @ out)
        new = new + out * near[:, None] * 1.3
    return new


def hang_free(x):
    """Behind, the cloth falls straight from the widest point of the seat and bridges what is hollow."""
    x = x.copy()
    low = (x[:, 1] < H[1] + 0.20) & (x[:, 2] > 0) & (np.abs(x[:, 0]) < 0.2)
    at = np.linspace(HEM, H[1] + 0.20, 12)
    out = np.array([np.max(x[low & (np.abs(x[:, 1] - y) < 0.02), 2], initial=0) for y in at])
    out = np.maximum.accumulate(out[::-1] * 1.0)[::-1]  # nothing below hangs further in
    want = np.interp(x[:, 1], at, out) * np.sqrt(np.clip(1 - (x[:, 0] / 0.215) ** 2, 0, 1)) - 0.004
    a = 0.8 * smooth(H[1] + 0.20, H[1] + 0.08, x[:, 1]) * (x[:, 2] > 0)
    x[:, 2] += np.maximum(0, want - x[:, 2]) * a
    return x


def hollow(x, t, reach=10, strength=26):
    """Shade in the folds, 0.45..1.1: how far a vertex lies under the cloth around it."""
    e = edges_of(t)
    A = smoothing(len(x), e)
    m = x.copy()
    for _ in range(reach):
        m = A @ m
    n = normals(m, t)
    d = ((x - m) * n).sum(1)
    return np.clip(1 + d * strength, 0.5, 1.12)


def settle(x, t, rounds=1, keep=0.5):
    A = smoothing(len(x), edges_of(t))
    for _ in range(rounds):
        x = x * keep + (A @ x) * (1 - keep)
    return x
