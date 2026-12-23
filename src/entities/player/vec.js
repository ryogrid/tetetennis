// Tiny allocation-light vector / quaternion helpers for the character code.
// Vectors are [x, y, z], quaternions are [x, y, z, w]. Kept free of Three.js so
// the body model and the animator are plain data in / data out and can run
// headless (scripts/motion-check.mjs).

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export function smooth(lo, hi, v) {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
}

export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const addScaled = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
export const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0],
];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export function norm(a, fallback = [0, 1, 0]) {
  const l = len(a);
  return l > 1e-6 ? [a[0] / l, a[1] / l, a[2] / l] : fallback.slice();
}
/** Component of `a` perpendicular to the unit vector `n`, normalised. */
export const perp = (a, n, fallback) => norm(addScaled(a, n, -dot(a, n)), fallback);

export const qIdent = () => [0, 0, 0, 1];
export function qMul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}
export const qInv = (q) => [-q[0], -q[1], -q[2], q[3]];
export function qRot(q, v) {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [
    v[0] + w * tx + y * tz - z * ty,
    v[1] + w * ty + z * tx - x * tz,
    v[2] + w * tz + x * ty - y * tx,
  ];
}
export function qAxis(axis, angle) {
  const s = Math.sin(angle / 2);
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)];
}
/**
 * Body orientation from yaw (about +y, positive turns to the player's left),
 * pitch (positive leans forward) and roll (positive leans to the right).
 */
export function qBody(yaw, pitch, roll) {
  return qMul(qAxis([0, 1, 0], yaw), qMul(qAxis([1, 0, 0], -pitch), qAxis([0, 0, 1], -roll)));
}
export function qSlerp(a, b, t) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const s = d < 0 ? -1 : 1;
  d *= s;
  let wa = 1 - t;
  let wb = t;
  if (d < 0.9995) {
    const th = Math.acos(d);
    const inv = 1 / Math.sin(th);
    wa = Math.sin((1 - t) * th) * inv;
    wb = Math.sin(t * th) * inv;
  }
  wb *= s;
  const q = [a[0] * wa + b[0] * wb, a[1] * wa + b[1] * wb, a[2] * wa + b[2] * wb, a[3] * wa + b[3] * wb];
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}
/** Shortest rotation taking unit vector `a` onto unit vector `b`. */
export function qFromTo(a, b) {
  const w = 1 + dot(a, b);
  if (w < 1e-4) {
    const ax = perp(Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], a);
    return [ax[0], ax[1], ax[2], 0];
  }
  const c = cross(a, b);
  const l = Math.hypot(c[0], c[1], c[2], w);
  return [c[0] / l, c[1] / l, c[2] / l, w / l];
}
/** Quaternion of the frame with the given Y axis and approximate Z axis. */
export function qFrameYZ(yAxis, zHint) {
  const y = norm(yAxis);
  const z = perp(zHint, y, perp([0.3, 0.2, 1], y));
  const x = cross(y, z);
  const tr = x[0] + y[1] + z[2];
  if (tr > 0) {
    const s = 0.5 / Math.sqrt(tr + 1);
    return [(y[2] - z[1]) * s, (z[0] - x[2]) * s, (x[1] - y[0]) * s, 0.25 / s];
  }
  if (x[0] > y[1] && x[0] > z[2]) {
    const s = 2 * Math.sqrt(1 + x[0] - y[1] - z[2]);
    return [0.25 * s, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s];
  }
  if (y[1] > z[2]) {
    const s = 2 * Math.sqrt(1 + y[1] - x[0] - z[2]);
    return [(y[0] + x[1]) / s, 0.25 * s, (z[1] + y[2]) / s, (z[0] - x[2]) / s];
  }
  const s = 2 * Math.sqrt(1 + z[2] - x[0] - y[1]);
  return [(z[0] + x[2]) / s, (z[1] + y[2]) / s, 0.25 * s, (x[1] - y[0]) / s];
}
