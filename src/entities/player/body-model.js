// The player's skeleton: every bone and its place in the bind pose. The body itself is
// built ahead of time by scripts/figure and loaded by figure.js.
//
// Bind pose: standing at the origin facing -z, legs straight, arms held 50
// degrees out from the body with the palms facing in. All bones are flat (no
// hierarchy): animator.js writes each bone's root-space transform directly.
import { add, addScaled, norm, qFrameYZ, qIdent, scale, sub } from './vec.js';
import { GRIP_ANGLE } from './metrics.js';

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

const ARM_BIND = 0.873; // 50 degrees from hanging straight down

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
