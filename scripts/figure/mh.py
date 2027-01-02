"""Reads the MakeHuman base mesh, its shape targets, joints and weights (all CC0)."""
import json
from pathlib import Path

import numpy as np

# How the athlete differs from the average: MakeHuman targets and how much of each.
SHAPE = [
    ('macrodetails/caucasian-male-young', 1.0),
    ('macrodetails/universal-male-young-averagemuscle-averageweight', 0.24),
    ('macrodetails/universal-male-young-maxmuscle-averageweight', 0.44),
    ('macrodetails/universal-male-young-averagemuscle-minweight', 0.1),
    ('macrodetails/universal-male-young-maxmuscle-minweight', 0.22),
    ('macrodetails/proportions/male-young-averagemuscle-averageweight-idealproportions', 0.55),
    *[(f'armslegs/{s}-{part}', amount) for s in 'lr' for part, amount in (
        ('lowerarm-muscle-incr', 0.35), ('lowerleg-muscle-incr', 0.35), ('upperleg-muscle-incr', 0.25),
        ('upperarm-shoulder-muscle-incr', 0.3))],
]


class Base:
    def __init__(self, root):
        root = Path(root) / 'makehuman' / 'data'
        self.root = root
        v, vt, faces, groups, group = [], [], [], [], ''
        for line in (root / '3dobjs' / 'base.obj').read_text().splitlines():
            p = line.split()
            if not p:
                continue
            if p[0] == 'v':
                v.append([float(c) for c in p[1:4]])
            elif p[0] == 'vt':
                vt.append([float(c) for c in p[1:3]])
            elif p[0] == 'g':
                group = p[1]
            elif p[0] == 'f':
                faces.append([tuple(int(i) - 1 for i in q.split('/')[:2]) for q in p[1:]])
                groups.append(group)
        self.v, self.vt, self.faces, self.groups = np.array(v), np.array(vt), faces, np.array(groups)
        skel = json.loads((root / 'rigs' / 'default.mhskel').read_text())
        self.skel = skel
        w = json.loads((root / 'rigs' / 'default_weights.mhw').read_text())['weights']
        self.weights = w

    def target(self, name, amount):
        for line in (self.root / 'targets' / f'{name}.target').read_text().splitlines():
            p = line.split()
            if len(p) == 4 and not p[0].startswith('#'):
                self.v[int(p[0])] += amount * np.array([float(c) for c in p[1:]])

    def joint(self, bone, end='head'):
        return self.v[self.skel['joints'][self.skel['bones'][bone][end]]].mean(0)


def rot_between(a, b):
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b)
    c = np.cross(a, b)
    d = a @ b
    k = np.array([[0, -c[2], c[1]], [c[2], 0, -c[0]], [-c[1], c[0], 0]])
    return np.eye(3) + k + k @ k / (1 + d)


def axis(a, t):
    a = np.asarray(a, float) / np.linalg.norm(a)
    k = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    return np.eye(3) + np.sin(t) * k + (1 - np.cos(t)) * k @ k


def segment(a0, a1, b0, b1, s, spin=None):
    """Affine map of the limb a0-a1 onto b0-b1: turned, scaled by s across and to fit along."""
    u = (a1 - a0) / np.linalg.norm(a1 - a0)
    along = np.linalg.norm(b1 - b0) / np.linalg.norm(a1 - a0)
    st = s * np.eye(3) + (along - s) * np.outer(u, u)
    R = rot_between(a1 - a0, b1 - b0)
    if spin is not None:
        R = spin @ R
    M = R @ st
    return M, b0 - M @ a0


def load(root, shape=SHAPE, face=()):
    b = Base(root)
    for name, amount in [*shape, *face]:
        b.target(name, amount)
    b.v *= np.array([-0.1, 0.1, -0.1])  # decimetres facing +z -> metres facing -z, the right side at +x
    return b
