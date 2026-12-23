// The player's body: sculpted once per set of proportions into a single skinned
// mesh (skin, hair, kit, shoes and racket share one draw call and use vertex
// colours). Pure data out; ../player.js wraps it in a THREE.SkinnedMesh.
//
// Bind pose: standing at the origin facing -z, legs straight, arms held 50
// degrees out from the body with the palms facing in. All bones are flat (no
// hierarchy): animator.js writes each bone's root-space transform directly.
import {
  add, addScaled, clamp, cross, dot, lerp, norm, qFrameYZ, qIdent, scale, smooth, sub,
} from './vec.js';
import { RACKET, GRIP_ANGLE } from './metrics.js';
import { blend, ellipsoid, limb, smax, smin, surfaceNets } from './sdf-mesh.js';

const SIDED = [
  'clav', 'arm0', 'armMid', 'arm', 'elbow', 'fore', 'foreMid', 'wrist', 'hand',
  'hipHalf', 'thigh0', 'thigh', 'knee', 'shin', 'foot', 'toe',
];
/** Every bone, in skeleton order. Sided bones exist as nameR and nameL. */
export const BONES = [
  'pelvis', 'spine', 'chest', 'neck', 'head',
  ...SIDED.map((n) => `${n}R`), ...SIDED.map((n) => `${n}L`),
  'openL', 'racket',
];
const BONE_ID = Object.fromEntries(BONES.map((n, i) => [n, i]));

const ARM_BIND = 0.873; // 50 degrees from hanging straight down

const PAL = {
  skin: 0xeab38c,
  lips: 0xcf8a74,
  hair: 0x3a2418,
  brow: 0x2a1a12,
  eye: 0xf4f1ea,
  iris: 0x3a2618,
  white: 0xf2f3f4,
  trim: 0xe9ebee,
  shorts: 0x1d2433,
  sock: 0xeef0f2,
  shoe: 0xf0f1f3,
  sole: 0x2b2f38,
  frame: 0x15181d,
  grip: 0xe6e2d6,
  strings: 0xf0efdf,
};

const srgb = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const rgb = (hex) => [srgb(((hex >> 16) & 255) / 255), srgb(((hex >> 8) & 255) / 255), srgb((hex & 255) / 255)];
const tint = (c, s) => [c[0] * s, c[1] * s, c[2] * s];
const mixc = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/** Root-space rest transform of every bone: { name: { p, q } }. */
export function bindPose(m) {
  const out = {};
  const I = qIdent();
  const set = (n, p, q = I) => { out[n] = { p, q }; };
  set('pelvis', [0, m.hipJointY, 0]);
  set('spine', [0, m.hipJointY + 0.2 * m.k, 0]);
  set('chest', [0, m.hipJointY + 0.32 * m.k, 0]);
  set('neck', [0, m.shoulderHeight + 0.04 * m.k, 0.015 * m.k]);
  set('head', [0, m.headCenterY - 0.075 * m.k, 0.01 * m.k]);
  for (const [s, sx] of [['R', 1], ['L', -1]]) {
    const d = [sx * Math.sin(ARM_BIND), -Math.cos(ARM_BIND), 0];
    const q = qFrameYZ(scale(d, -1), [0, 0, 1]);
    const S = [sx * m.shoulderJointX, m.shoulderJointY, 0];
    const E = addScaled(S, d, m.upperArmLen);
    const W = addScaled(E, d, m.wristLen);
    set(`clav${s}`, S);
    set(`arm0${s}`, S, q); set(`armMid${s}`, S, q); set(`arm${s}`, S, q);
    set(`elbow${s}`, E, q); set(`fore${s}`, E, q); set(`foreMid${s}`, E, q);
    set(`wrist${s}`, W, q);
    // The gripping hand is modelled around the handle (its +y).
    set(`hand${s}`, addScaled(E, d, m.forearmLen), handBindQuat(d));
    if (s === 'L') set('openL', W, q);
    const H = [sx * m.pelvisHalfWidth, m.hipJointY, 0];
    const K = [H[0], H[1] - m.thighLen, 0];
    const A = [H[0], K[1] - m.shinLen, 0];
    set(`hipHalf${s}`, H); set(`thigh0${s}`, H); set(`thigh${s}`, H);
    set(`knee${s}`, K); set(`shin${s}`, K);
    set(`foot${s}`, A);
    set(`toe${s}`, [A[0], A[1] - m.ankleHeight + 0.02 * m.k, -m.ballOfFoot]);
  }
  const h = out.handR;
  set('racket', h.p, h.q);
  return out;
}

// Handle direction that puts the wrist behind the grip when the forearm points
// along `d` and the thumb side faces forward.
function handBindQuat(d) {
  const fwd = [0, 0, -1];
  const y = norm(add(scale(d, Math.cos(GRIP_ANGLE)), scale(fwd, Math.sin(GRIP_ANGLE))));
  const back = norm(sub(scale(fwd, Math.cos(GRIP_ANGLE)), scale(d, Math.sin(GRIP_ANGLE))));
  return qFrameYZ(y, back);
}

// ---------------------------------------------------------------- mesh store

class Mesh {
  constructor() {
    this.position = []; this.normal = []; this.color = [];
    this.skinIndex = []; this.skinWeight = []; this.index = [];
  }

  vertex(p, n, c, w) {
    this.position.push(p[0], p[1], p[2]);
    this.normal.push(n[0], n[1], n[2]);
    this.color.push(c[0], c[1], c[2]);
    const top = Object.entries(w).filter((e) => e[1] > 0.004).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((a, e) => a + e[1], 0) || 1;
    for (let i = 0; i < 4; i++) {
      this.skinIndex.push(top[i] ? BONE_ID[top[i][0]] : 0);
      this.skinWeight.push(top[i] ? top[i][1] / sum : 0);
    }
    return this.position.length / 3 - 1;
  }

  /**
   * Polygonise a sculpted part. `color(p, n)` and `weight(p)` are evaluated per
   * vertex; creases are darkened from the distance field itself. `mirror`
   * also adds the left-hand copy of a right-hand part.
   */
  sculpt({ f, lo, hi, cell, color, weight, ao = 0.05, mirror = false }) {
    const s = surfaceNets(f, lo, hi, cell);
    for (const side of mirror ? [1, -1] : [1]) {
      const base = this.position.length / 3;
      for (let i = 0; i < s.pos.length; i += 3) {
        const p = [s.pos[i], s.pos[i + 1], s.pos[i + 2]];
        const n = [s.nrm[i], s.nrm[i + 1], s.nrm[i + 2]];
        const open = clamp(f(p[0] + n[0] * ao, p[1] + n[1] * ao, p[2] + n[2] * ao) / ao, 0, 1);
        let w = weight(p);
        if (side < 0) {
          const mw = {};
          for (const key of Object.keys(w)) mw[key.replace(/R$/, 'L')] = w[key];
          w = mw;
        }
        this.vertex(
          [p[0] * side, p[1], p[2]], [n[0] * side, n[1], n[2]],
          tint(color(p, n, side), 0.55 + 0.45 * open), w,
        );
      }
      for (let i = 0; i < s.index.length; i += 3) {
        const [a, b, c] = [s.index[i], s.index[i + 1], s.index[i + 2]];
        if (side > 0) this.index.push(base + a, base + b, base + c);
        else this.index.push(base + a, base + c, base + b);
      }
    }
  }

  /**
   * Sweep an elliptical section along `pts`. `zAxis` is the section's depth
   * direction; radii are [across, depth] or a function of the point index.
   */
  tube(pts, radii, zAxis, color, w, { closed = false, sides = 8 } = {}) {
    const n = pts.length;
    const base = this.position.length / 3;
    for (let i = 0; i < n; i++) {
      const prev = pts[closed ? (i + n - 1) % n : Math.max(0, i - 1)];
      const next = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
      const t = norm(sub(next, prev));
      const x = norm(cross(t, zAxis));
      const z = norm(cross(x, t));
      const [rx, rz] = typeof radii === 'function' ? radii(i) : radii;
      for (let j = 0; j < sides; j++) {
        const a = (j / sides) * Math.PI * 2;
        const nn = norm(add(scale(x, Math.cos(a) / rx), scale(z, Math.sin(a) / rz)));
        this.vertex(
          add(pts[i], add(scale(x, Math.cos(a) * rx), scale(z, Math.sin(a) * rz))),
          nn, typeof color === 'function' ? color(i, a) : color, w,
        );
      }
    }
    const rings = closed ? n : n - 1;
    for (let i = 0; i < rings; i++) {
      for (let j = 0; j < sides; j++) {
        const a = base + i * sides + j;
        const b = base + i * sides + ((j + 1) % sides);
        const c = base + ((i + 1) % n) * sides + j;
        const d = base + ((i + 1) % n) * sides + ((j + 1) % sides);
        this.index.push(a, c, b, b, c, d);
      }
    }
    if (!closed) {
      for (const [ring, sgn] of [[0, -1], [n - 1, 1]]) {
        const t = scale(norm(sub(pts[n - 1], pts[0])), sgn);
        const col = typeof color === 'function' ? color(ring, 0) : color;
        const c0 = this.vertex(pts[ring], t, col, w);
        const rim = [];
        for (let j = 0; j < sides; j++) {
          const q = (base + ring * sides + j) * 3;
          rim.push(this.vertex(this.position.slice(q, q + 3), t, col, w));
        }
        for (let j = 0; j < sides; j++) {
          const a = rim[j]; const b = rim[(j + 1) % sides];
          if (sgn > 0) this.index.push(c0, b, a); else this.index.push(c0, a, b);
        }
      }
    }
  }

  ball(c, r, color, w, seg = 10) {
    const base = this.position.length / 3;
    for (let i = 0; i <= seg; i++) {
      const th = (i / seg) * Math.PI;
      for (let j = 0; j <= seg; j++) {
        const ph = (j / seg) * Math.PI * 2;
        const n = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)];
        this.vertex(addScaled(c, n, r), n, color(n), w);
      }
    }
    for (let i = 0; i < seg; i++) {
      for (let j = 0; j < seg; j++) {
        const a = base + i * (seg + 1) + j;
        const b = a + seg + 1;
        this.index.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }
}

// ---------------------------------------------------------------- body parts

export function buildBodyModel(m, shirtHex) {
  const mesh = new Mesh();
  const bind = bindPose(m);
  const k = m.k;
  const v = (x, y, z) => [x * k, y * k, z * k];
  const C = Object.fromEntries(Object.entries(PAL).map(([n, h]) => [n, rgb(h)]));
  C.shirt = rgb(shirtHex);
  C.shirtDark = tint(C.shirt, 0.45);

  // landmarks (right side)
  const S = bind.arm0R.p;
  const E = bind.elbowR.p;
  const W = bind.wristR.p;
  const H = bind.thighR.p;
  const K = bind.kneeR.p;
  const A = bind.footR.p;
  const armD = norm(sub(E, S));
  const armX = [Math.cos(ARM_BIND), Math.sin(ARM_BIND), 0]; // back-of-arm side, up/out
  const onArm = (t, x = 0, z = 0) => add(addScaled(S, armD, t), [armX[0] * x, armX[1] * x, z]);
  const onLeg = (y, x = 0, z = 0) => [H[0] + x, y, z];
  const sh = m.shoulderJointY;
  const neckY = m.shoulderHeight + 0.012 * k; // base of the neck
  const hy = m.hipJointY;
  const hc = m.headCenterY;
  const both = (f) => (x, y, z) => f(Math.abs(x), y, z);

  const trunkWeight = (y) => {
    const a = smooth(hy + 0.07 * k, hy + 0.21 * k, y);
    const b = smooth(hy + 0.24 * k, hy + 0.40 * k, y);
    return { pelvis: 1 - a, spine: a * (1 - b), chest: a * b };
  };
  const scaled = (w, s) => {
    const o = {};
    for (const key of Object.keys(w)) o[key] = w[key] * s;
    return o;
  };
  // Blend along the arm: swing-only at the deltoid, full twist at the elbow,
  // then on to a forearm that pronates towards the wrist.
  const armWeight = (p) => {
    const t = dot(sub(p, S), armD);
    const L = m.upperArmLen;
    if (t < L) {
      const e = smooth(L - 0.055 * k, L, t);
      const u = clamp(t / (L * 0.8), 0, 1) * 2;
      return {
        arm0R: (1 - e) * clamp(1 - u, 0, 1),
        armMidR: (1 - e) * (1 - Math.abs(u - 1)),
        armR: (1 - e) * clamp(u - 1, 0, 1),
        elbowR: e,
      };
    }
    const e = 1 - smooth(L, L + 0.055 * k, t);
    const u = clamp((t - L - 0.04 * k) / (m.wristLen * 0.75), 0, 1) * 2;
    return {
      elbowR: e,
      foreR: (1 - e) * clamp(1 - u, 0, 1),
      foreMidR: (1 - e) * (1 - Math.abs(u - 1)),
      wristR: (1 - e) * clamp(u - 1, 0, 1),
    };
  };
  const legWeight = (p) => {
    const t = H[1] - p[1];
    const L = m.thighLen;
    if (t < L) {
      const e = smooth(L - 0.07 * k, L, t);
      const h = 1 - smooth(0.02 * k, 0.12 * k, t);
      const u = smooth(0.05 * k, L * 0.8, t);
      return {
        hipHalfR: h, thigh0R: (1 - h) * (1 - e) * (1 - u), thighR: (1 - h) * (1 - e) * u, kneeR: e,
      };
    }
    const e = 1 - smooth(L, L + 0.07 * k, t);
    return { kneeR: e, shinR: 1 - e };
  };

  // shorts first: the shirt hangs over them
  const shortEnd = H[1] - m.thighLen * 0.6;
  const pelvisF = blend(0.05 * k, [
    ellipsoid([0, hy + 0.045 * k, 0.004 * k], v(0.156, 0.12, 0.115)),
    both(ellipsoid([0.07 * k, hy - 0.005 * k, 0.058 * k], v(0.082, 0.092, 0.08))), // glutes
  ]);
  const shortLeg = limb(onLeg(hy - 0.01 * k, -0.004 * k), onLeg(shortEnd - 0.03 * k, 0.004 * k), 0.099 * k, 0.1 * k, 1.04);
  const shortsF = (x, y, z) => {
    const ax = Math.abs(x);
    const fold = 0.004 * k * Math.sin(Math.atan2(z, ax - H[0]) * 7) * smooth(hy - 0.03 * k, shortEnd, y);
    // keep a gap between the legs
    const leg = smax(shortLeg(ax, y, z) + fold, 0.006 * k - ax, 0.01 * k);
    return smax(smin(pelvisF(x, y, z), leg, 0.035 * k), shortEnd - y, 0.006 * k);
  };

  // --- shirt ---------------------------------------------------------------
  const torso = blend(0.05 * k, [
    ellipsoid([0, sh - 0.19 * k, 0.005 * k], v(0.158, 0.2, 0.112)), // rib cage
    limb([-0.115 * k, sh - 0.045 * k, 0.012 * k], [0.115 * k, sh - 0.045 * k, 0.012 * k], 0.072 * k, 0.072 * k),
    both(ellipsoid([0.07 * k, sh - 0.125 * k, -0.05 * k], v(0.092, 0.075, 0.05))), // chest
    both(ellipsoid([0.105 * k, sh - 0.19 * k, 0.045 * k], v(0.06, 0.13, 0.062))), // back
    limb([0, sh - 0.03 * k, 0.02 * k], [0, neckY + 0.02 * k, 0.014 * k], 0.09 * k, 0.062 * k),
    both(limb([0.03 * k, neckY - 0.012 * k, 0.018 * k], [0.15 * k, sh + 0.018 * k, 0.012 * k], 0.045 * k, 0.05 * k)), // trapezius
    ellipsoid([0, sh - 0.38 * k, 0.002 * k], v(0.147, 0.17, 0.105)), // waist
    ellipsoid([0, hy + 0.045 * k, 0.012 * k], v(0.172, 0.17, 0.134)), // hem over the hips
  ]);
  const sleeveEnd = m.upperArmLen * 0.52;
  const sleeve = limb(onArm(0.0), onArm(sleeveEnd + 0.02 * k), 0.066 * k, 0.066 * k);
  const cap = ellipsoid(onArm(0.05 * k, 0.008 * k), v(0.064, 0.074, 0.064));
  const sleeveCut = (x, y, z) => dot(sub([x, y, z], S), armD) - sleeveEnd;
  const sleeves = (x, y, z) => smax(smin(sleeve(x, y, z), cap(x, y, z), 0.02 * k), sleeveCut(x, y, z), 0.008 * k);
  const hemY = hy - 0.012 * k;
  const neckline = (y, z) => y - (neckY + 0.03 * k) - z * 0.35; // dips at the front
  const shirtF = (x, y, z) => {
    const ax = Math.abs(x);
    const fold = 0.0035 * k * Math.sin((ax * 46) / k + (y * 30) / k) * smooth(sh - 0.2 * k, sh - 0.34 * k, y);
    let d = smin(torso(x, y, z), sleeves(ax, y, z), 0.045 * k) + fold;
    if (y < hy + 0.16 * k) d = smin(d, shortsF(x, y, z) - 0.011 * k, 0.02 * k);
    // neckline: an inclined cut, only across the neck itself
    const slope = Math.min(neckline(y, z), 0.1 * k - ax);
    return smax(smax(d, hemY - y, 0.006 * k), slope, 0.006 * k);
  };
  mesh.sculpt({
    f: shirtF,
    lo: [-0.42 * k, hemY - 0.03 * k, -0.18 * k],
    hi: [0.42 * k, sh + 0.12 * k, 0.18 * k],
    cell: 0.0165 * k,
    color: (p) => {
      const ax = Math.abs(p[0]);
      const cut = sleeveCut(ax, p[1], p[2]);
      if (cut > -0.018 * k && ax > S[0] && p[1] > sh - 0.35 * k) return C.trim; // sleeve band
      const side = Math.abs(p[2] - 0.004 * k) < 0.03 * k && p[1] < sh - 0.1 * k && ax < S[0] + 0.02 * k;
      return side ? C.shirtDark : C.shirt;
    },
    weight: (p) => {
      const q = [Math.abs(p[0]), p[1], p[2]];
      const s = p[0] >= 0 ? 'R' : 'L';
      const dA = sleeves(q[0], q[1], q[2]);
      const dT = torso(p[0], p[1], p[2]);
      const t = dot(sub(q, S), armD);
      const arm = smooth(-0.02 * k, 0.03 * k, dT - dA) * smooth(-0.045 * k, 0.05 * k, t);
      const near = smooth(0.06 * k, 0.17 * k, q[0]) * smooth(sh - 0.17 * k, sh - 0.03 * k, q[1]) * (1 - arm);
      const w = scaled(trunkWeight(p[1]), 1 - arm - near);
      w[`clav${s}`] = near;
      const aw = armWeight(q);
      for (const key of Object.keys(aw)) w[key.replace(/R$/, s)] = aw[key] * arm;
      return w;
    },
  });

  // ribbed collar: a loop where the neckline leaves the shirt
  const collar = [];
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const r = [0.064 * k, 0.062 * k];
    const z = 0.012 * k + Math.cos(a) * r[1];
    collar.push([Math.sin(a) * r[0], neckY + 0.03 * k + z * 0.35, z]);
  }
  mesh.tube(collar, [0.0075 * k, 0.012 * k], norm([0, 1, -0.35]), C.trim, { chest: 1 }, { closed: true, sides: 8 });

  // --- shorts --------------------------------------------------------------
  mesh.sculpt({
    f: shortsF,
    lo: [-0.25 * k, shortEnd - 0.03 * k, -0.17 * k],
    hi: [0.25 * k, hy + 0.19 * k, 0.19 * k],
    cell: 0.0165 * k,
    color: (p) => {
      const q = Math.abs(p[0]) - H[0];
      if (p[1] < shortEnd + 0.014 * k) return C.trim;
      if (q > 0.05 * k && Math.abs(p[2] - 0.004 * k) < 0.022 * k) return C.shirt; // side stripe
      return C.shorts;
    },
    weight: (p) => {
      const s = p[0] >= 0 ? 'R' : 'L';
      const leg = smooth(0.05 * k, -0.06 * k, p[1] - hy);
      const w = { pelvis: 1 - leg };
      const lw = legWeight([Math.abs(p[0]), p[1], p[2]]);
      for (const key of Object.keys(lw)) w[key.replace(/R$/, s)] = lw[key] * leg;
      // the crotch stays with the pelvis instead of tearing between the legs
      const mid = 1 - smooth(0.0, 0.05 * k, Math.abs(p[0]));
      const low = smooth(hy - 0.16 * k, hy - 0.06 * k, p[1]);
      const keep = mid * low;
      for (const key of Object.keys(w)) w[key] *= 1 - keep;
      w.pelvis += keep;
      return w;
    },
  });

  // --- arms ----------------------------------------------------------------
  const L1 = m.upperArmLen;
  const armF = blend(0.022 * k, [
    limb(onArm(L1 * 0.25), onArm(L1), 0.045 * k, 0.034 * k),
    ellipsoid(onArm(L1 * 0.56, 0, -0.018 * k), v(0.033, 0.036, 0.036)), // biceps
    limb(onArm(L1 * 0.4, 0.002 * k, -0.016 * k), onArm(L1 * 0.74, 0, -0.012 * k), 0.034 * k, 0.029 * k),
    limb(onArm(L1 * 0.32, 0.004 * k, 0.018 * k), onArm(L1 * 0.72, 0, 0.013 * k), 0.035 * k, 0.027 * k), // triceps
    limb(onArm(L1 + 0.012 * k, 0.008 * k, -0.006 * k), onArm(L1 + 0.11 * k, 0.006 * k, -0.002 * k), 0.037 * k, 0.036 * k),
    limb(onArm(L1 + 0.05 * k, -0.01 * k, 0.004 * k), onArm(L1 + 0.15 * k, 0, 0), 0.034 * k, 0.03 * k),
    limb(onArm(L1 + 0.1 * k), onArm(L1 + m.wristLen + 0.012 * k), 0.035 * k, 0.0235 * k),
    ellipsoid(onArm(L1 + 0.004 * k, 0, 0.02 * k), v(0.019, 0.02, 0.02)), // point of the elbow
  ]);
  mesh.sculpt({
    f: armF,
    lo: sub(onArm(L1 + m.wristLen), v(0.42, 0.05, 0.075)).map((c, i) => (i === 0 ? S[0] : c)),
    hi: [W[0] + 0.05 * k, S[1] - 0.02 * k, 0.075 * k],
    cell: 0.0135 * k,
    mirror: true,
    color: (p) => {
      const t = dot(sub(p, S), armD);
      if (t > L1 + m.wristLen - 0.075 * k && t < L1 + m.wristLen - 0.012 * k) return C.white; // sweatband
      return t < sleeveEnd + 0.03 * k ? tint(C.skin, 0.6) : C.skin; // in the sleeve's shade
    },
    weight: armWeight,
  });
  // sweatbands: a rounded cuff just above each wrist
  const cuff = [];
  const cuffR = [0.026, 0.0335, 0.0355, 0.036, 0.0355, 0.0335, 0.026];
  for (let i = 0; i < cuffR.length; i++) cuff.push(onArm(L1 + m.wristLen - (0.082 - i * 0.0115) * k));
  for (const sx of [1, -1]) {
    mesh.tube(cuff.map((p) => [p[0] * sx, p[1], p[2]]), (i) => [cuffR[i] * k, cuffR[i] * k], [0, 0, 1],
      C.white, { [sx > 0 ? 'wristR' : 'wristL']: 1 }, { sides: 16 });
  }

  // --- legs ----------------------------------------------------------------
  const kx = 0.0;
  const legF = blend(0.026 * k, [
    limb(onLeg(H[1] - 0.12 * k), onLeg(K[1] + 0.02 * k), 0.08 * k, 0.052 * k),
    limb(onLeg(H[1] - 0.16 * k, 0.012 * k, -0.02 * k), onLeg(K[1] + 0.09 * k, 0.008 * k, -0.018 * k), 0.066 * k, 0.043 * k), // quadriceps
    ellipsoid(onLeg(K[1] + 0.085 * k, -0.028 * k, -0.018 * k), v(0.026, 0.05, 0.028)), // vastus medialis
    limb(onLeg(H[1] - 0.18 * k, 0, 0.022 * k), onLeg(K[1] + 0.06 * k, 0, 0.018 * k), 0.052 * k, 0.03 * k), // hamstrings
    ellipsoid(onLeg(K[1] - 0.002 * k, kx, -0.03 * k), v(0.03, 0.036, 0.022)), // kneecap
    limb(onLeg(K[1]), onLeg(K[1] - 0.07 * k, 0, 0.004 * k), 0.046 * k, 0.045 * k),
    limb(onLeg(K[1] - 0.02 * k, 0, -0.012 * k), onLeg(A[1] + 0.03 * k, 0, -0.004 * k), 0.038 * k, 0.029 * k), // shin
    ellipsoid(onLeg(K[1] - 0.115 * k, 0.016 * k, 0.026 * k), v(0.034, 0.085, 0.036)), // calf, outer head
    ellipsoid(onLeg(K[1] - 0.128 * k, -0.018 * k, 0.026 * k), v(0.035, 0.092, 0.038)), // calf, inner head
    limb(onLeg(K[1] - 0.2 * k, 0, 0.018 * k), onLeg(A[1] + 0.01 * k, 0, 0.02 * k), 0.032 * k, 0.019 * k), // Achilles
    limb(onLeg(A[1] + 0.04 * k), onLeg(A[1] - 0.01 * k), 0.03 * k, 0.032 * k),
  ]);
  const sockTop = A[1] + 0.105 * k;
  const legsF = (x, y, z) => {
    const sock = smooth(sockTop + 0.004 * k, sockTop - 0.004 * k, y) * 0.0055 * k
      + smooth(0.014 * k, 0.004 * k, Math.abs(y - sockTop + 0.01 * k)) * 0.002 * k;
    return legF(x, y, z) - sock;
  };
  mesh.sculpt({
    f: legsF,
    lo: [H[0] - 0.1 * k, A[1] - 0.05 * k, -0.1 * k],
    hi: [H[0] + 0.1 * k, H[1] - 0.1 * k, 0.11 * k],
    cell: 0.0155 * k,
    mirror: true,
    color: (p) => {
      if (p[1] < sockTop) return Math.abs(p[1] - sockTop + 0.03 * k) < 0.008 * k ? C.shirt : C.sock;
      return tint(C.skin, 0.62 + 0.38 * smooth(shortEnd + 0.02 * k, shortEnd - 0.05 * k, p[1]));
    },
    weight: (p) => {
      const f = 1 - smooth(A[1] - 0.01 * k, A[1] + 0.045 * k, p[1]);
      return { ...scaled(legWeight(p), 1 - f), footR: f };
    },
  });

  // --- shoes ---------------------------------------------------------------
  const sole = A[1] - m.ankleHeight; // ground level in the bind pose
  const toeZ = -0.182 * k;
  const F = (x, y, z) => [H[0] + x * k, sole + y * k, z * k];
  const upper = blend(0.03 * k, [
    limb(F(0, 0.07, 0.03), F(0, 0.05, -0.05), 0.04 * k, 0.043 * k),
    limb(F(0, 0.05, -0.04), F(-0.004, 0.032, -0.135), 0.044 * k, 0.038 * k, 1.0),
    ellipsoid(F(-0.002, 0.03, -0.125), v(0.046, 0.034, 0.062)),
    ellipsoid(F(0, 0.045, 0.042), v(0.036, 0.05, 0.038)), // heel counter
    limb(F(0, 0.075, 0.012), F(0, 0.1, 0.012), 0.041 * k, 0.04 * k),
  ]);
  const outline = blend(0.05 * k, [
    ellipsoid(F(-0.002, 0.012, -0.105), v(0.051, 0.05, 0.079)),
    ellipsoid(F(0, 0.012, 0.03), v(0.04, 0.05, 0.05)),
    ellipsoid(F(0.004, 0.012, -0.04), v(0.041, 0.05, 0.07)),
  ]);
  const shoeF = (x, y, z) => {
    const up = smax(upper(x, y, z), y - (sole + 0.098 * k), 0.006 * k);
    const base = smax(outline(x, y, z), Math.abs(y - sole - 0.014 * k) - 0.014 * k, 0.006 * k);
    return smax(smin(up, base, 0.006 * k), sole - y, 0.003 * k);
  };
  mesh.sculpt({
    f: shoeF,
    lo: [H[0] - 0.075 * k, sole - 0.02 * k, toeZ - 0.03 * k],
    hi: [H[0] + 0.075 * k, sole + 0.12 * k, 0.11 * k],
    cell: 0.0095 * k,
    mirror: true,
    ao: 0.03,
    color: (p, n, side) => {
      const y = (p[1] - sole) / k;
      const x = (p[0] - H[0]) / k;
      const z = p[2] / k;
      void side;
      if (y < 0.011) return C.sole;
      if (y < 0.028) return C.white;
      if (y > 0.088) return C.sole;
      if (z < -0.02 && z > -0.1 && Math.abs(x) < 0.017 && n[1] > 0.4) {
        return Math.sin(z * 420) > 0 ? C.white : C.shirtDark; // laces
      }
      if (Math.abs(x) > 0.02 && Math.abs(z + 0.045 + (y - 0.05) * 0.8) < 0.013) return C.shirt;
      if (z > 0.045) return C.shirt;
      return C.shoe;
    },
    weight: (p) => {
      const t = smooth(-m.ballOfFoot + 0.018 * k, -m.ballOfFoot - 0.018 * k, p[2]);
      return { footR: 1 - t, toeR: t };
    },
  });

  // --- hands ---------------------------------------------------------------
  const seg = (pts, r) => pts.slice(1).map((p, i) => limb(pts[i], p, r * (1 - i * 0.05), r * (1 - (i + 1) * 0.05)));
  {
    // right hand closed round the handle; handle along +y, wrist at -y/+z
    const cw = Math.cos(GRIP_ANGLE) * m.handLen;
    const sw = Math.sin(GRIP_ANGLE) * m.handLen;
    const wrist = [0.004 * k, -cw, sw];
    const prims = [
      limb(wrist, [0.017 * k, -0.012 * k, 0.026 * k], 0.0255 * k, 0.024 * k, 0.9, 0),
      limb([0.021 * k, -0.026 * k, 0.012 * k], [0.021 * k, 0.026 * k, 0.004 * k], 0.021 * k, 0.02 * k),
      limb([0.01 * k, -0.01 * k, 0.034 * k], [-0.012 * k, 0.012 * k, 0.026 * k], 0.021 * k, 0.017 * k), // thumb pad
    ];
    for (let i = 0; i < 4; i++) {
      const y = (0.031 - i * 0.0205) * k;
      const r = (i === 3 ? 0.0088 : 0.0102) * k;
      const dy = -0.003 * k * i;
      prims.push(...seg([
        [0.027 * k, y, -0.008 * k], [0.016 * k, y + dy * 0.4, -0.031 * k],
        [-0.012 * k, y + dy, -0.03 * k], [-0.0265 * k, y + dy, -0.01 * k], [-0.022 * k, y + dy, 0.008 * k],
      ], r));
    }
    prims.push(...seg([
      [-0.008 * k, 0.012 * k, 0.03 * k], [-0.027 * k, 0.034 * k, 0.014 * k], [-0.025 * k, 0.052 * k, -0.01 * k],
    ], 0.0118 * k));
    const handF = blend(0.0075 * k, prims);
    const q = bind.handR;
    const local = new Mesh();
    local.sculpt({
      f: handF,
      lo: v(-0.055, -0.09, -0.06),
      hi: v(0.06, 0.08, 0.095),
      cell: 0.0072 * k,
      ao: 0.016,
      color: () => C.skin,
      weight: () => ({ handR: 1 }),
    });
    appendPlaced(mesh, local, q, 'handR', false);
    appendPlaced(mesh, local, bind.handL, 'handL', true);
  }
  {
    // relaxed left hand: +y up the forearm, palm towards +x, thumb towards -z
    const prims = [
      limb([0, 0.012 * k, 0], [0.003 * k, -0.02 * k, 0], 0.0235 * k, 0.024 * k, 1.1),
      limb([0.002 * k, -0.03 * k, -0.018 * k], [0.004 * k, -0.082 * k, -0.026 * k], 0.0185 * k, 0.0145 * k),
      limb([0.002 * k, -0.03 * k, 0.012 * k], [0.004 * k, -0.074 * k, 0.026 * k], 0.0185 * k, 0.0135 * k),
      limb([0.002 * k, -0.03 * k, 0], [0.003 * k, -0.082 * k, 0], 0.019 * k, 0.0145 * k),
    ];
    for (let i = 0; i < 4; i++) {
      const z = (-0.028 + i * 0.0185) * k;
      const l = [0.94, 1.04, 1, 0.8][i] * k;
      const y0 = (-0.085 + (i === 3 ? 0.01 : 0) - (i === 1 ? 0.003 : 0)) * k;
      prims.push(...seg([
        [0.003 * k, y0, z], [0.011 * k, y0 - 0.036 * l, z * 1.08],
        [0.026 * k, y0 - 0.058 * l, z * 1.06], [0.042 * k, y0 - 0.07 * l, z],
      ], (i === 3 ? 0.0085 : 0.0098) * k));
    }
    prims.push(...seg([
      [0.004 * k, -0.018 * k, -0.018 * k], [0.018 * k, -0.045 * k, -0.045 * k], [0.03 * k, -0.075 * k, -0.052 * k],
    ], 0.0125 * k));
    const local = new Mesh();
    local.sculpt({
      f: blend(0.008 * k, prims),
      lo: v(-0.035, -0.19, -0.075),
      hi: v(0.07, 0.045, 0.055),
      cell: 0.0075 * k,
      ao: 0.016,
      color: () => C.skin,
      weight: () => ({ openL: 1 }),
    });
    appendPlaced(mesh, local, bind.openL, 'openL', false);
  }

  // --- head and neck -------------------------------------------------------
  const P = (x, y, z) => [x * k, hc + y * k, z * k];
  const skull = blend(0.03 * k, [
    ellipsoid(P(0, 0.026, 0.016), v(0.0745, 0.088, 0.092)),
    ellipsoid(P(0, -0.02, -0.02), v(0.062, 0.085, 0.07)),
    ellipsoid(P(0, -0.07, -0.028), v(0.047, 0.036, 0.052)), // jaw
  ]);
  const features = blend(0.012 * k, [
    skull,
    ellipsoid(P(0, -0.096, -0.066), v(0.021, 0.015, 0.016)), // chin
    both(ellipsoid(P(0.042, -0.024, -0.058), v(0.021, 0.017, 0.022))), // cheekbones
    limb(P(-0.031, 0.019, -0.079), P(0.031, 0.019, -0.079), 0.0125 * k, 0.0125 * k), // brow ridge
    both(ellipsoid(P(0.078, -0.006, 0.012), v(0.0085, 0.029, 0.017))), // ears
  ]);
  const nose = blend(0.008 * k, [
    limb(P(0, 0.012, -0.085), P(0, -0.027, -0.105), 0.0075 * k, 0.0115 * k),
    both(ellipsoid(P(0.0105, -0.032, -0.095), v(0.0075, 0.0065, 0.0095))),
  ]);
  const lips = blend(0.004 * k, [
    ellipsoid(P(0, -0.0565, -0.0845), v(0.021, 0.005, 0.009)),
    ellipsoid(P(0, -0.066, -0.0835), v(0.018, 0.0056, 0.009)),
  ]);
  const sockets = both(ellipsoid(P(0.031, -0.001, -0.095), v(0.0165, 0.0115, 0.019)));
  const neckF = blend(0.02 * k, [
    limb([0, neckY - 0.03 * k, 0.02 * k], P(0, -0.05, 0.016), 0.058 * k, 0.051 * k),
    both(limb(P(0.05, -0.05, 0.02), [0.014 * k, neckY - 0.01 * k, -0.034 * k], 0.013 * k, 0.012 * k)), // neck muscles
    limb(P(0, -0.08, -0.01), [0, neckY - 0.02 * k, -0.02 * k], 0.034 * k, 0.04 * k),
  ]);
  const headF = (x, y, z) => {
    let d = smin(features(x, y, z), nose(x, y, z), 0.009 * k);
    d = smin(d, lips(x, y, z), 0.005 * k);
    d = smax(d, -sockets(x, y, z), 0.01 * k);
    return smin(d, neckF(x, y, z), 0.022 * k);
  };
  const headWeight = (p) => {
    const a = smooth(neckY, neckY + 0.04 * k, p[1]);
    const b = smooth(neckY + 0.045 * k, neckY + 0.1 * k, p[1] - p[2] * 0.3);
    return { chest: 1 - a, neck: a * (1 - b), head: a * b };
  };
  // hair: a shell over the skull, cut along the hairline
  const hairline = (x, y, z) => { // > 0 on the hair side
    const yy = (y - hc) / k;
    const zz = z / k;
    const ax = Math.abs(x) / k;
    const front = yy - 0.058 + (zz + 0.06) * 0.95 - ax * 0.28;
    const nape = 0.115 * smooth(0.0, 0.07, zz) - 0.018 + yy + zz * 0.35;
    return Math.max(front, Math.min(nape, zz - 0.012 + yy * 0.12)) * k * 0.8;
  };
  mesh.sculpt({
    f: headF,
    lo: [-0.1 * k, neckY - 0.03 * k, -0.13 * k],
    hi: [0.1 * k, hc + 0.13 * k, 0.12 * k],
    cell: 0.0066 * k,
    ao: 0.022,
    color: (p) => {
      const y = (p[1] - hc) / k;
      const z = p[2] / k;
      const ax = Math.abs(p[0]) / k;
      if (z < -0.06 && lips(p[0], p[1], p[2]) < -0.0005 * k) return C.lips;
      const arch = 0.0235 - Math.abs(ax - 0.028) * 0.18;
      if (z < -0.06 && ax > 0.013 && ax < 0.046 && Math.abs(y - arch) < 0.0036) return C.brow;
      const stubble = smooth(-0.035, -0.06, y) * smooth(0.03, -0.01, z) * smooth(-0.118, -0.105, y);
      const base = mixc(C.skin, tint(C.skin, 0.72), stubble * 0.55);
      return hairline(p[0], p[1], p[2]) > -0.004 * k && y > -0.06 ? C.hair : base;
    },
    weight: headWeight,
  });
  mesh.sculpt({
    f: (x, y, z) => {
      const tex = 0.0022 * k * (Math.sin((x * 150) / k + Math.sin((z * 60) / k) * 2) * Math.cos((z * 95) / k + (y * 40) / k));
      const lift = 0.0095 * k + 0.007 * k * smooth(hc + 0.05 * k, hc + 0.12 * k, y);
      return smax(skull(x, y, z) - lift + tex, -hairline(x, y, z), 0.008 * k);
    },
    lo: [-0.1 * k, hc - 0.1 * k, -0.11 * k],
    hi: [0.1 * k, hc + 0.145 * k, 0.13 * k],
    cell: 0.009 * k,
    ao: 0.02,
    color: (p) => tint(C.hair, 0.85 + 0.5 * Math.abs(Math.sin((p[0] * 120) / k + (p[2] * 40) / k))),
    weight: () => ({ head: 1 }),
  });
  // headband: a loop that follows the skull a little above the brow
  const loop = [];
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    const at = (r) => [Math.sin(a) * r, hc + 0.05 * k - Math.cos(a) * r * -0.17, Math.cos(a) * r];
    let lo = 0.03 * k;
    let hi = 0.16 * k;
    for (let n = 0; n < 16; n++) {
      const r = (lo + hi) / 2;
      const p = at(r);
      if (skull(p[0], p[1], p[2]) < lerp(0.0085, 0.0165, smooth(-0.03, 0.04, p[2] / k)) * k) lo = r; else hi = r;
    }
    const p = at(lo);
    loop.push([p[0], hc + 0.05 * k - p[2] * 0.17, p[2]]);
  }
  mesh.tube(loop, [0.0065 * k, 0.018 * k], norm([0, 1, 0.17]), C.white, { head: 1 }, { closed: true, sides: 10 });
  for (const sx of [1, -1]) {
    mesh.ball(P(sx * 0.0305, -0.0015, -0.0725), 0.0128 * k, (n) => {
      if (n[1] > 0.3) return tint(C.skin, 0.8); // upper lid
      if (n[1] < -0.42) return C.skin;
      return C.eye;
    }, { head: 1 }, 16);
    mesh.ball(P(sx * 0.0302, -0.0015, -0.0788), 0.0076 * k, () => C.iris, { head: 1 }, 10);
    mesh.ball(P(sx * 0.0302, -0.0015, -0.0832), 0.0036 * k, () => tint(C.iris, 0.3), { head: 1 }, 8);
  }

  buildRacket(mesh, bind.racket, C, k);

  return {
    bones: BONES,
    bind,
    position: new Float32Array(mesh.position),
    normal: new Float32Array(mesh.normal),
    color: new Float32Array(mesh.color),
    skinIndex: new Uint16Array(mesh.skinIndex),
    skinWeight: new Float32Array(mesh.skinWeight),
    index: new Uint32Array(mesh.index),
  };
}

function rotate(q, a) {
  const [x, y, z, w] = q;
  const tx = 2 * (y * a[2] - z * a[1]);
  const ty = 2 * (z * a[0] - x * a[2]);
  const tz = 2 * (x * a[1] - y * a[0]);
  return [
    a[0] + w * tx + y * tz - z * ty, a[1] + w * ty + z * tx - x * tz, a[2] + w * tz + x * ty - y * tx,
  ];
}

/** Copy a part modelled in a bone's own frame into bind space. */
function appendPlaced(mesh, part, bone, name, mirror) {
  const base = mesh.position.length / 3;
  const s = mirror ? -1 : 1;
  for (let i = 0; i < part.position.length; i += 3) {
    mesh.vertex(
      add(bone.p, rotate(bone.q, [part.position[i] * s, part.position[i + 1], part.position[i + 2]])),
      rotate(bone.q, [part.normal[i] * s, part.normal[i + 1], part.normal[i + 2]]),
      part.color.slice(i, i + 3), { [name]: 1 },
    );
  }
  for (let i = 0; i < part.index.length; i += 3) {
    const [a, b, c] = [part.index[i], part.index[i + 1], part.index[i + 2]];
    if (mirror) mesh.index.push(base + a, base + c, base + b);
    else mesh.index.push(base + a, base + b, base + c);
  }
}

// Racket in its own frame: +y butt -> tip, face normal along z.
function buildRacket(mesh, bone, C, k) {
  const r = new Mesh();
  const w = { racket: 1 };
  const Z = [0, 0, 1];
  const { butt, gripEnd, sweet, headHalfLen: hl, headHalfWidth: hw } = RACKET;
  void k; // a racket is the same size for every player
  // butt cap + wrapped grip
  const grip = [];
  for (let i = 0; i <= 14; i++) grip.push([0, lerp(butt, gripEnd, i / 14), 0]);
  r.tube(grip, (i) => (i < 2 ? [0.0185, 0.0205] : [0.0148 + (i % 2) * 0.0007, 0.0168 + (i % 2) * 0.0007]),
    Z, (i) => (i === 14 ? C.frame : i % 2 ? C.grip : tint(C.grip, 0.82)), w, { sides: 8 });
  // hoop
  const hoop = [];
  const N = 36;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2 - Math.PI / 2;
    const sq = 1 + 0.03 * Math.sin(2 * a) ** 2;
    hoop.push([Math.cos(a) * hw * sq, sweet + Math.sin(a) * hl * sq, 0]);
  }
  r.tube(hoop, [0.0062, 0.0115], Z, (i) => {
    const t = Math.abs(((i / N) * 2) % 1 - 0.5);
    return t < 0.16 ? C.shirt : i > N * 0.38 && i < N * 0.62 ? C.white : C.frame;
  }, w, { closed: true, sides: 8 });
  // throat
  for (const sx of [1, -1]) {
    const pts = [];
    for (let i = 0; i <= 7; i++) {
      const t = i / 7;
      pts.push([sx * lerp(0.007, hw * 0.72, t ** 1.35), lerp(gripEnd - 0.008, sweet - hl * 0.74, t), 0]);
    }
    r.tube(pts, [0.0075, 0.0112], Z, (i) => (i > 1 && i < 5 ? C.shirt : C.frame), w);
  }
  // strings: 16 mains x 19 crosses, a flat ribbon on each face
  const ribbon = (a, b) => {
    const side = scale(norm(cross(sub(b, a), Z)), 0.0011);
    for (const f of [1, -1]) {
      const n = [0, 0, f];
      const o = [0, 0, f * 0.0006];
      const i0 = r.vertex(add(add(a, side), o), n, C.strings, w);
      const i1 = r.vertex(add(sub(a, side), o), n, C.strings, w);
      const i2 = r.vertex(add(add(b, side), o), n, C.strings, w);
      const i3 = r.vertex(add(sub(b, side), o), n, C.strings, w);
      if (f > 0) r.index.push(i0, i2, i1, i1, i2, i3); else r.index.push(i0, i1, i2, i1, i3, i2);
    }
  };
  for (let i = 0; i < 16; i++) {
    const x = lerp(-0.92, 0.92, i / 15);
    const h = Math.sqrt(1 - x * x) * hl;
    ribbon([x * hw, sweet - h, 0], [x * hw, sweet + h, 0]);
  }
  for (let i = 0; i < 19; i++) {
    const y = lerp(-0.94, 0.94, i / 18);
    const h = Math.sqrt(1 - y * y) * hw;
    ribbon([-h, sweet + y * hl, 0], [h, sweet + y * hl, 0]);
  }
  appendPlaced(mesh, r, bone, 'racket', false);
}
