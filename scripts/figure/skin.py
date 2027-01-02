"""Paints the skin: one texture over the base mesh's own layout, coloured by where on the body a point lies."""
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter
from scipy.spatial import cKDTree

from pose import BIND, smooth

SIZE = 1024
HAIR = np.array([0.30, 0.205, 0.13])


def raster(uv, tris, values, size=SIZE):
    """Interpolates per-corner `values` over the triangles; returns the image and the mask of what is covered."""
    out = np.zeros((size, size, values.shape[-1]))
    hit = np.zeros((size, size), bool)
    p = uv * size - 0.5
    for t, val in zip(p[tris], values):
        lo = np.maximum(np.floor(t.min(0)).astype(int), 0)
        hi = np.minimum(np.ceil(t.max(0)).astype(int), size - 1)
        if (hi < lo).any():
            continue
        gx, gy = np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1))
        a, b, c = t
        den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(den) < 1e-9:
            continue
        u = ((b[1] - c[1]) * (gx - c[0]) + (c[0] - b[0]) * (gy - c[1])) / den
        v = ((c[1] - a[1]) * (gx - c[0]) + (a[0] - c[0]) * (gy - c[1])) / den
        w = 1 - u - v
        inside = (u >= -0.02) & (v >= -0.02) & (w >= -0.02)
        iy, ix = gy[inside], gx[inside]
        out[iy, ix] = u[inside, None] * val[0] + v[inside, None] * val[1] + w[inside, None] * val[2]
        hit[iy, ix] = True
    return out, hit


def noise(p, scale, seed):
    rnd = np.random.default_rng(seed)
    out = np.zeros(p.shape[:-1])
    for _ in range(24):
        k = rnd.normal(0, 1, 3)
        k *= rnd.uniform(0.6, 1.5) / scale / np.linalg.norm(k)
        out += np.sin(p @ k * 6.28 + rnd.uniform(0, 6.28))
    return out / np.sqrt(12)


def paint(uv, tris, pos, shade, landmarks, seed=5):
    """`pos` and `shade` per vertex of `tris`; landmarks: eyes, mouth, lid rims. Returns the picture."""
    val = np.concatenate([pos[tris], shade[tris][..., None]], -1)
    img, hit = raster(uv, tris, val)
    p, ao = img[..., :3], img[..., 3]
    x, y, z = p[..., 0], p[..., 1], p[..., 2]
    ax = np.abs(x)
    eye, mouth = landmarks['eye'], landmarks['mouth']
    rnd = np.random.default_rng(seed)
    grain = rnd.normal(0, 1, (SIZE, SIZE))
    fine = gaussian_filter(grain, 0.7) * 1.9

    col = np.ones((SIZE, SIZE, 3)) * np.array([0.795, 0.585, 0.465])
    col *= (1 + 0.02 * noise(p, 0.16, 1) + 0.014 * noise(p, 0.03, 2) + 0.018 * fine)[..., None]

    def mix(to, a):
        nonlocal col
        a = np.clip(a, 0, 1)[..., None]
        col = col * (1 - a) + np.asarray(to) * a

    def spot(c, r, power=1.0):
        d = np.sqrt(((p - c) ** 2).sum(-1)) / r
        return np.exp(-d * d * 2) * power
    face = smooth(1.545, 1.60, y) * smooth(0.0, -0.04, z)
    red = np.array([0.80, 0.44, 0.36])
    # blood close under the skin: cheeks, nose, ears, and the joints
    for c, r, a in [((0.045, eye[1] - 0.035, -0.118), 0.032, 0.34), ((0, eye[1] - 0.036, -0.155), 0.02, 0.4),
                    ((0.088, eye[1] - 0.02, -0.005), 0.032, 0.42), ((0, eye[1] + 0.045, -0.125), 0.05, 0.10),
                    (BIND['elbowR'][0] + [0, 0, 0.035], 0.05, 0.4), (BIND['kneeR'][0] + [0, 0, -0.05], 0.07, 0.34)]:
        q = np.stack([ax, y, z], -1)
        mix(red, np.exp(-((q - c) ** 2).sum(-1) / r ** 2 * 1.6) * a)
    # arms and face have seen more sun than what the clothes cover
    sun = smooth(0.25, 0.42, ax) * 0.5 + face * 0.25
    col *= (1 - sun[..., None] * np.array([0.05, 0.09, 0.11]))

    # beard shadow: jaw, chin and upper lip
    beard = smooth(eye[1] - 0.045, eye[1] - 0.075, y + 0.35 * np.maximum(0, z + 0.10)) * smooth(1.530, 1.552, y)
    beard *= smooth(0.012, -0.018, z) * (1 - spot(np.array([0, mouth[1] + 0.001, mouth[2]]), 0.016))
    beard *= 1 - 0.75 * smooth(0.022, 0.05, ax) * smooth(mouth[1] + 0.0, mouth[1] + 0.02, y)
    mix(col * np.array([0.72, 0.74, 0.80]), beard * (0.42 + 0.2 * np.clip(fine, -1, 1)))

    # lips
    lx = ax / 0.0235
    arch = np.clip(1 - lx ** 2, 0, 1) ** 0.6
    seam = landmarks['lips']  # where they meet
    at = np.linspace(0, 0.024, 9)
    line = [np.median(seam[np.argsort(np.abs(np.abs(seam[:, 0]) - c))[:10], 1]) for c in at]
    dy = y - np.interp(ax, at, line)
    bow = 1 - 0.25 * np.exp(-(ax / 0.004) ** 2)
    upper = smooth(0.0072, 0.0052, dy / np.maximum(arch * bow, 0.05)) * (dy >= 0)
    lower = smooth(0.0098, 0.0072, -dy / np.maximum(arch, 0.05)) * (dy < 0)
    lips = (upper + lower) * (lx < 1) * (z < mouth[2] + 0.022)
    mix([0.70, 0.40, 0.35], lips * 0.55)
    mix([0.28, 0.14, 0.12], np.exp(-(dy / 0.0009) ** 2) * (lx < 1.02) * (z < mouth[2] + 0.025) * 0.5)

    # eyebrows: hairs combed outwards along an arch
    bx = (ax - 0.013) / 0.042
    arc = eye[1] + 0.0225 + 0.006 * np.sin(np.clip(bx, 0, 1) * 2.4) - 0.005 * np.clip(bx - 0.62, 0, 1) * 2
    thick = 0.0046 * smooth(-0.06, 0.1, bx) * (1 - 0.72 * smooth(0.45, 1.0, bx))
    hairs = np.sin((ax * 1.0 - (y - arc) * 1.3) * 3600 + noise(p, 0.01, 9) * 2) * 0.5 + 0.5
    brow = smooth(1.45, 0.3, np.abs(y - arc) / np.maximum(thick, 1e-4)) * (bx > -0.05) * (bx < 1.02) * (z < -0.07)
    mix(HAIR * 0.72, brow * (0.5 + 0.3 * hairs))

    # lids and lashes, and the thin skin round the eyes
    rim = cKDTree(landmarks['rim'])
    near = hit & (np.abs(y - eye[1]) < 0.03) & (z < -0.05)
    d = np.full((SIZE, SIZE), 1.0)
    d[near] = rim.query(np.stack([x, y, z], -1)[near])[0]
    top = smooth(-0.004, 0.002, y - eye[1])
    mix([0.60, 0.40, 0.34], np.exp(-(d / 0.007) ** 2) * 0.45)
    mix([0.10, 0.065, 0.05], np.exp(-(d / (0.0011 + 0.0011 * top)) ** 2) * (0.5 + 0.5 * top))

    # roots of the hair, so that no bare scalp shows
    col = col * (1 - landmarks['scalp'](p)[..., None]) + HAIR * 0.75 * landmarks['scalp'](p)[..., None]
    warm = np.array([1.0, 0.93, 0.89])  # light bounced within the skin is red: shade is never grey
    col *= ao[..., None] ** (1 / warm) * 1.0
    # spread the edges outwards, so that the smaller mip levels take in no black
    i = distance_transform_edt(~hit, return_distances=False, return_indices=True)
    col = col[i[0], i[1]]
    return Image.fromarray((np.clip(col, 0, 1) * 255).astype(np.uint8)[::-1])
