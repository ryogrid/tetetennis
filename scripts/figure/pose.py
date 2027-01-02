"""Moves the MakeHuman figure from its own stance into the game's bind pose and gives it the game's bones."""
import json
import subprocess
from pathlib import Path

import numpy as np

from mh import axis, segment

HERE = Path(__file__).parent
GAME = json.loads(subprocess.run(['node', HERE / 'metrics.mjs'], capture_output=True, text=True, check=True).stdout)
M = GAME['metrics']
BIND = {n: (np.array(b['p'], float), np.array(b['q'], float)) for n, b in GAME['bind'].items()}
BONES = GAME['bones']
SIZE = 1.05  # MakeHuman's average height -> the game's
HANDLE_R = 0.0165


def quat(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def smooth(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


GROUP = {}
for g, names in {
    'arm': 'upperarm01 upperarm02 lowerarm01 lowerarm02', 'hand': 'wrist metacarpal finger', 'clav': 'clavicle shoulder01',
    'trunk': 'spine02 spine03 spine04 spine05 breast root pelvis', 'top': 'spine01 neck01',
    'leg': 'upperleg01 upperleg02 lowerleg01 lowerleg02', 'foot': 'foot toe',
}.items():
    for n in names.split():
        GROUP[n] = g


def group_of(bone):
    stem = bone.split('.')[0]
    for n in (stem, stem.split('-')[0].rstrip('0123456789')):
        if n in GROUP:
            return GROUP[n]
    return 'head'


class Posed:
    """v: bind pose positions; w: {game bone: weight per vertex}; open_*: the left hand when it holds nothing."""

    def __init__(self, base):
        self.base = base
        n = len(base.v)
        self.mhw = {}
        total = np.zeros(n)
        for bone, pairs in base.weights.items():
            w = np.zeros(n)
            for i, a in pairs:
                w[i] += a
            self.mhw[bone] = w
            total += w
        for w in self.mhw.values():
            w /= np.maximum(total, 1e-9)
        self.g = {}
        for bone, w in self.mhw.items():
            g = group_of(bone)
            self.g[g] = self.g.get(g, 0) + w
        self.v = base.v.copy()
        self._place()

    # ------------------------------------------------------------ whole body
    def _place(self):
        b = self.base
        J = b.joint
        v0 = b.v
        hip, sh = J('upperleg01.R'), J('upperarm01.R')
        eye = J('eye.R')
        H = BIND['thighR'][0]
        S = BIND['arm0R'][0]
        # trunk: across by one factor, upwards in two pieces, the head at its own size
        ky = [hip[1] - 0.4, hip[1], sh[1], J('neck01')[1], J('head')[1], 1.2]
        up = lambda y: M['headCenterY'] + 0.006 + (y - eye[1]) * SIZE
        to = [H[1] - 0.42, H[1], S[1], up(ky[3]) - 0.004, up(ky[4]), up(1.2)]
        y = np.interp(v0[:, 1], ky, to)
        wide = np.interp(v0[:, 1], [sh[1], J('head')[1]], [S[0] / sh[0], SIZE])
        zo = np.interp(v0[:, 1], [hip[1], sh[1], J('head')[1]], [-hip[2] * SIZE, 0.018, 0.03])
        trunk = np.stack([v0[:, 0] * wide, y, v0[:, 2] * SIZE + zo], 1)

        out = np.zeros_like(v0)
        body = self.g['trunk'] + self.g['top'] + self.g['head'] + self.g['clav']
        out += trunk * body[:, None]
        for side, sx in (('R', 1), ('L', -1)):
            f = np.array([sx, 1, 1])
            E, W = BIND['elbowR'][0] * f, BIND['wristR'][0] * f
            K, A = BIND['kneeR'][0] * f, BIND['footR'][0] * f
            e0, w0 = J(f'lowerarm01.{side}'), J(f'wrist.{side}')
            k0, a0 = J(f'lowerleg01.{side}'), J(f'foot.{side}')
            maps = {
                'upperarm': segment(J(f'upperarm01.{side}'), e0, S * f, E, SIZE),
                'lowerarm': segment(e0, w0, E, W, SIZE),
                'upperleg': segment(J(f'upperleg01.{side}'), k0, H * f, K, SIZE),
                'lowerleg': segment(k0, a0, K, A, SIZE),
            }
            # the elbow's point looks back, the thumb forward; the forearm turns in between
            maps['upperarm'] = self._spun(maps['upperarm'], self._bump(side, maps['upperarm'], E, S * f), S * f, E)
            hand = self._hand_dir(side, maps['lowerarm'], W, E)
            for bone, w in self.mhw.items():
                if not bone.endswith(side):
                    continue
                stem = bone.split('.')[0]
                part = next((p for p in maps if stem.startswith(p)), None)
                if stem.startswith(('foot', 'toe')):
                    part = 'lowerleg'
                if group_of(bone) == 'hand':
                    part = 'lowerarm'
                if part is None:
                    continue
                MA, t = maps[part]
                p = v0 @ MA.T + t
                if part == 'lowerarm':
                    u = np.clip((p - E) @ (W - E) / ((W - E) @ (W - E)), 0, 1)
                    ang = hand['elbow'] + (hand['wrist'] - hand['elbow']) * smooth(0.08, 0.95, u)
                    p = E + self._turn(p - E, (W - E) / np.linalg.norm(W - E), ang)
                out += p * w[:, None]
        self.v = out

    def _turn(self, p, u, a):
        c, s = np.cos(a)[:, None], np.sin(a)[:, None]
        return p * c + np.cross(u, p) * s + u * (p @ u)[:, None] * (1 - c)

    def _spun(self, m, a, p0, p1):
        R = axis(p1 - p0, a)
        return R @ m[0], p0 + R @ (m[1] - p0)

    def _elbow_back(self, side):
        """Where the point of the elbow looks: against the pull of both halves of the arm."""
        J = self.base.joint
        a = J(f'upperarm01.{side}') - J(f'lowerarm01.{side}')
        b = J(f'wrist.{side}') - J(f'lowerarm01.{side}')
        return -(a / np.linalg.norm(a) + b / np.linalg.norm(b))

    def _bump(self, side, m, E, S):
        """Angle that brings the point of the elbow to the back (+z)."""
        return self._angle_to(m[0] @ self._elbow_back(side), np.array([0, 0, 1.0]), (E - S) / np.linalg.norm(E - S))

    def _angle_to(self, d, want, u):
        d = d - u * (d @ u)
        want = want - u * (want @ u)
        return np.arctan2(np.cross(d, want) @ u, d @ want)

    def _hand_dir(self, side, m, W, E):
        J = self.base.joint
        u = (W - E) / np.linalg.norm(W - E)
        thumb = m[0] @ (J(f'finger2-1.{side}') - J(f'finger5-1.{side}'))  # little finger -> index
        back = m[0] @ self._elbow_back(side)
        ew = self._angle_to(back, np.array([0, 0, 1.0]), u)
        ww = self._angle_to(thumb, np.array([0, 0, -1.0]), u)
        ww = ew + (ww - ew + np.pi) % (2 * np.pi) - np.pi
        return {'elbow': ew, 'wrist': ww}

    # ------------------------------------------------------------- fingers
    def fingers(self, side, flex, spread=(0, 0, 0, 0), thumb=(0, 0)):
        """{(finger, joint): (R, t)}: what bending the fingers by `flex` radians does to each finger bone."""
        J = self.base.joint
        sign = 1 if side == 'R' else -1
        palm = np.cross(J(f'finger2-1.{side}') - J(f'wrist.{side}'), J(f'finger5-1.{side}') - J(f'wrist.{side}')) * sign
        palm /= np.linalg.norm(palm)  # the way the palm looks
        maps = {}
        for i in range(1, 6):
            R, t = np.eye(3), np.zeros(3)
            for j in range(1, 4):
                head, tail = J(f'finger{i}-{j}.{side}'), J(f'finger{i}-{j}.{side}', 'tail')
                d = (tail - head) / np.linalg.norm(tail - head)
                ax = np.cross(d, palm)
                L = np.eye(3)
                if i == 1:
                    ax = ax * 0.55 + palm * sign * 0.83  # the thumb closes across the palm
                    if j == 1:
                        L = axis(np.cross(d, palm), thumb[0]) @ axis(d, thumb[1] * sign)
                elif j == 1:
                    L = axis(palm, spread[i - 2] * sign)
                L = L @ axis(ax, flex[i - 1][j - 1])
                R, t = R @ L, R @ (head - L @ head) + t
                maps[(i, j)] = (R, t)
        return maps

    def bent(self, side, flex, spread=(0, 0, 0, 0), thumb=(0, 0)):
        """All vertices in MakeHuman's stance, with the fingers of one hand bent."""
        v = self.base.v
        out, rest = np.zeros_like(v), np.ones(len(v))
        for (i, j), (R, t) in self.fingers(side, flex, spread, thumb).items():
            w = self.mhw[f'finger{i}-{j}.{side}']
            out += (v @ R.T + t) * w[:, None]
            rest = rest - w
        return out + v * np.clip(rest, 0, 1)[:, None]
