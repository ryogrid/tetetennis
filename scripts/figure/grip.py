"""Closes the MakeHuman hand round the racket's handle: a fit of the hand's place and its finger joints."""
import numpy as np
from scipy.optimize import least_squares
from scipy.spatial.transform import Rotation

from pose import HANDLE_R, M, SIZE

THICK = 0.0085  # half a finger, joint line -> skin


def unpack(q):
    flex = np.zeros((5, 3))
    flex[1:, 0], flex[1:, 1], flex[1:, 2] = q[6:10], q[10:14], q[14:18]
    flex[0] = [0, q[18], q[19]]
    return flex, q[22:26], (q[20], q[21])


def fit(posed, side='R'):
    """Returns vertices of the gripping hand in the handle's frame: +y along the shaft, the wrist at -y and +z."""
    b = posed.base
    wrist = b.joint(f'wrist.{side}')
    cw, sw = np.cos(0.87) * M['handLen'], np.sin(0.87) * M['handLen']
    want_w = np.array([0.004, -cw, sw])

    def place(q):
        return Rotation.from_rotvec(q[3:6]).as_matrix() * SIZE, q[0:3]

    def cost(q):
        flex, spread, thumb = unpack(q)
        maps = posed.fingers(side, flex, spread, thumb)
        R, t = place(q)
        to = lambda p: R @ (p - wrist) + t
        r = [(t - want_w) * 25]
        goal = HANDLE_R + THICK
        for i in range(1, 6):
            for j in range(1, 4):
                A, c = maps[(i, j)]
                h = to(A @ b.joint(f'finger{i}-{j}.{side}') + c)
                e = to(A @ b.joint(f'finger{i}-{j}.{side}', 'tail') + c)
                for p, w in ((h, 0.5 if j == 1 else 1), ((h + e) / 2, 1), (e, 1)):
                    d = np.hypot(p[0], p[2]) - goal
                    r.append([d * 60 * w * (0.35 if i == 1 and j == 1 else 1)])
                if j == 3:  # fingers lie side by side across the handle, the index a little apart
                    r.append([(e[1] - [0.016, 0.03, 0.008, -0.013, -0.033][i - 1]) * 30])
                if j == 1 and i > 1:
                    r.append([(h[1] - [0.036, 0.014, -0.008, -0.029][i - 2]) * 40, min(0, h[0] - 0.015) * 40])
        r.append((q[6:18] - np.array([0.9] * 4 + [1.25] * 4 + [0.7] * 4)) * 0.12)
        r.append((q[18:22] - np.array([0.35, 0.5, 0.35, 0.2])) * 0.1)
        r.append(q[22:26] * 0.25)
        return np.concatenate([np.ravel(a) for a in r])

    # knuckles ahead (-z), thumb side up the shaft (+y), palm towards -x
    J = lambda n: b.joint(f'{n}.{side}')
    f = J('finger3-1') - wrist
    f /= np.linalg.norm(f)
    u = J('finger2-1') - J('finger5-1')
    u -= f * (u @ f)
    u /= np.linalg.norm(u)
    src = np.stack([f, u, np.cross(f, u)], 1)
    fw = np.array([0.15, 0.55, -0.82])
    fw /= np.linalg.norm(fw)
    uw = np.array([0, 1.0, 0]) - fw * fw[1]
    uw /= np.linalg.norm(uw)
    dst = np.stack([fw, uw, np.cross(fw, uw)], 1)
    q0 = np.concatenate([want_w, Rotation.from_matrix(dst @ src.T).as_rotvec(), [0.9] * 4, [1.25] * 4, [0.7] * 4, [0.35, 0.5, 0.35, 0.2], [0] * 4])
    lo, hi = np.full(26, -np.inf), np.full(26, np.inf)
    lo[6:20], hi[6:20] = -0.05, np.array([1.5] * 4 + [1.75] * 4 + [1.1] * 4 + [1.1, 1.2])
    lo[20:26], hi[20:26] = [-0.9, -0.9, -0.3, -0.3, -0.3, -0.3], [0.9, 0.9, 0.3, 0.3, 0.3, 0.3]
    sol = least_squares(cost, q0, bounds=(lo, hi), max_nfev=80)
    flex, spread, thumb = unpack(sol.x)
    v = posed.bent(side, flex, spread, thumb)
    R, t = place(sol.x)
    print('grip: cost %.3f, flex\n%s' % (sol.cost, flex.round(2)))
    return (v - wrist) @ R.T + t
