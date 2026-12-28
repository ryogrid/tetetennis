// The dive: off the ground, stretched out level to the ball, down on chest and
// forearms, a short slide, and up again over one knee. Written facing the way of
// the dive; animator.js turns it there and puts the strings on the ball.
//
// Axes as in motions.js, but heights of `pel` (here `h`, the hip joints) and feet
// are above the court. The clock `p` runs 0..1 from the take-off to the contact and
// in seconds from there on.
import { track } from './motions.js';

const KEYS = [
  [0, {
    h: 0.7, prot: [0, 0.5, 0], crot: [0, 0.25, 0],
    rh: [0.26, 0.92, -0.42], rd: [0.1, 0.45, -0.9], re: [0.7, -0.6, 0.3],
    lh: [-0.3, 0.95, -0.35], le: [-0.8, -0.3, 0.4],
    fr: [0.13, 0.0, 0.42], pr: 0.7, fl: [-0.13, 0.0, -0.08], pl: 0.05,
  }],
  [0.4, {
    h: 0.7, prot: [0, 0.95, 0], crot: [0, 0.05, 0],
    rh: [0.22, 0.95, -0.8], rd: [0.05, 0.25, -0.96], re: [0.75, -0.45, 0.2],
    lh: [-0.34, 0.85, -0.6], le: [-0.9, -0.1, 0.3],
    fr: [0.13, 0.26, 0.78], pr: 1.2, fl: [-0.12, 0.02, 0.5], pl: 1.0,
  }],
  [1, {
    h: 0.5, prot: [0, 1.3, 0], crot: [0, -0.22, 0], // `h` is set by the height of the ball
    rh: [0.12, 0.6, -1.25], rd: [0, 0.05, -1], re: [0.8, -0.3, 0.1],
    lh: [-0.34, 0.42, -0.92], le: [-0.9, 0.1, 0.2],
    fr: [0.13, 0.5, 0.88], pr: 1.35, fl: [-0.12, 0.4, 0.87], pl: 1.35,
  }],
  [1.15, {
    h: 0.2, prot: [0, 1.5, 0], crot: [0, -0.32, 0],
    rh: [0.24, 0.12, -1.2], rd: [0.1, 0.1, -0.98], re: [0.85, 0.15, 0.1],
    lh: [-0.34, 0.07, -0.88], le: [-0.9, 0.3, 0.2],
    fr: [0.14, 0.34, 0.84], pr: 1.4, fl: [-0.13, 0.22, 0.86], pl: 1.4,
  }],
  [1.35, {
    h: 0.17, prot: [0, 1.52, 0], crot: [0, -0.26, 0],
    rh: [0.27, 0.1, -1.16], rd: [0.12, 0.1, -0.98], re: [0.85, 0.2, 0.1],
    lh: [-0.36, 0.06, -0.8], le: [-0.9, 0.35, 0.2],
    fr: [0.15, 0.02, 0.89], pr: 1.4, fl: [-0.15, 0.02, 0.89], pl: 1.4,
  }],
  [1.55, {
    h: 0.2, prot: [0, 1.46, 0], crot: [0, -0.3, 0],
    rh: [0.3, 0.1, -0.86], rd: [0.1, 0.12, -0.98], re: [0.85, 0.35, 0.25],
    lh: [-0.34, 0.06, -0.62], le: [-0.8, 0.4, 0.5],
    fr: [0.15, 0.02, 0.84], pr: 1.35, fl: [-0.15, 0.02, 0.86], pl: 1.35,
  }],
  [1.8, {
    h: 0.46, prot: [0, 1.0, 0], crot: [0, 0.0, 0],
    rh: [0.3, 0.16, -0.62], rd: [0.05, 0.25, -0.96], re: [0.8, 0.3, 0.4],
    lh: [-0.27, 0.07, -0.56], le: [-0.8, 0.2, 0.6],
    fr: [0.15, 0.1, 0.12], pr: 0.35, fl: [-0.14, 0.02, 0.5], pl: 1.15,
  }],
  [2.0, {
    h: 0.6, prot: [0, 0.72, 0], crot: [0, 0.12, 0],
    rh: [0.28, 0.62, -0.5], rd: [-0.05, 0.5, -0.86], re: [0.7, -0.4, 0.4],
    lh: [-0.05, 0.62, -0.42], le: [-0.8, -0.2, 0.5],
    fr: [0.17, 0.0, -0.18], pr: 0, fl: [-0.15, 0.0, 0.4], pl: 0.9,
  }],
  [2.2, {
    h: 0.76, prot: [0, 0.3, 0], crot: [0, 0.14, 0],
    rh: [0.14, 0.98, -0.42], rd: [-0.36, 0.7, -0.6], re: [0.55, -0.7, 0.35],
    lh: [-0.1, 1.08, -0.48], le: [-0.6, -0.7, 0.3],
    fr: [0.24, 0.0, -0.05], pr: 0, fl: [-0.24, 0.0, 0.1], pl: 0.1,
  }],
];

/** The last moment of the motion (seconds after the contact). */
export const DIVE_END = 1.2;
/** When the body comes down on the court (seconds after the contact). */
export const DIVE_THUD = 0.12;

const CH = Object.keys(KEYS[0][1]);
const times = KEYS.map((k) => k[0]);
const tracks = Object.fromEntries(CH.map((ch) => {
  const v = KEYS.map((k) => k[1][ch]);
  return [ch, Array.isArray(v[0]) ? v[0].map((_, i) => track(times, v.map((x) => x[i]))) : [track(times, v)]];
}));

/** Everything about the body at `p`; a contact at height `y` lifts the flight. */
export function divePose(p, y) {
  const o = {};
  for (const ch of CH) {
    const v = tracks[ch].map((f) => f(p));
    o[ch] = v.length === 1 ? v[0] : v;
  }
  // the flight is as high as the ball asks for
  const up = Math.min(0.4, Math.max(-0.14, y * 0.62 + 0.18 - 0.5));
  const share = p <= 1 ? p * p : Math.max(0, 1 - (p - 1) / 0.13) ** 1.5;
  for (const at of ['rh', 'lh', 'fr', 'fl']) o[at][1] += up * share * (at[0] === 'f' ? 0.8 : 1);
  o.h += up * share;
  return o;
}
