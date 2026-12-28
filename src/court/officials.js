// The people who work at the match and what they sit on: an umpire on a high chair,
// two benches for the players, four ball kids. The furniture is merged into the
// mesh of the stands and the people are drawn by the crowd's shader (crowd.js).
// Everything stands at |x| >= 7.7 m, outside the players' run, and is dark blue, so
// that the ball stays readable in front of it.
import * as THREE from 'three';
import { bar, box, paint } from './geometry.js';

const CHAIR_X = -8.35;
const SEAT_Y = 1.62;
const HALF_PI = Math.PI / 2;

/** Where the umpire sits (the hips), and which way: across the net to the far side. */
export const UMPIRE = { seat: [CHAIR_X + 0.02, SEAT_Y + 0.05, 0], yaw: HALF_PI };

/** Ball kids, down on one knee: two at the net, two in the far corners. */
export const KIDS = [
  { at: [-7.75, 0.33, -0.95], yaw: HALF_PI },
  { at: [7.75, 0.33, 0], yaw: -HALF_PI },
  { at: [-8.7, 0.33, -17.7], yaw: 0.25 },
  { at: [8.7, 0.33, -17.7], yaw: -0.25 },
];

const NAVY = 0x1b3b66;
const STEEL = 0xb9c2cb;
const WOOD = 0x8d99a6;

/** Soft dark patch that keeps what stands on it from floating: no shadow is rendered. */
function patch(w, d, x, z) {
  const g = new THREE.CircleGeometry(0.5, 14).rotateX(-HALF_PI).scale(w, 1, d).translate(x, 0.007, z);
  return paint(g, 0x143c5a);
}

/** Painted parts, ready to be merged. */
export function officialParts() {
  const parts = [];
  // the chair: four legs leaning together, rungs to climb, a board in front, a sunshade
  const x = CHAIR_X;
  for (const z of [-1, 1]) {
    parts.push(bar([x + 0.62, 0, z * 0.42], [x + 0.26, SEAT_Y, z * 0.27], 0.028, STEEL));
    parts.push(bar([x - 0.5, 0, z * 0.42], [x - 0.26, SEAT_Y + 0.6, z * 0.27], 0.028, STEEL));
    parts.push(bar([x - 0.24, SEAT_Y + 0.24, z * 0.29], [x + 0.26, SEAT_Y + 0.24, z * 0.29], 0.022, STEEL));
    parts.push(bar([x + 0.26, SEAT_Y, z * 0.29], [x + 0.26, SEAT_Y + 0.24, z * 0.29], 0.018, STEEL));
  }
  for (let i = 1; i <= 4; i++) {
    const u = (i * 0.32) / SEAT_Y;
    parts.push(box(0.12, 0.03, 0.84 - 0.3 * u, x + 0.62 - 0.36 * u, i * 0.32, 0, STEEL));
  }
  parts.push(box(0.56, 0.05, 0.56, x, SEAT_Y - 0.03, 0, NAVY));
  parts.push(box(0.05, 0.6, 0.56, x - 0.27, SEAT_Y + 0.32, 0, NAVY));
  parts.push(box(0.03, 0.62, 0.72, x + 0.44, 0.92, 0, NAVY)); // the board
  parts.push(patch(1.7, 1.5, x + 0.05, 0));
  // a bench each side of it, with a bag and a towel
  for (const s of [-1, 1]) {
    const z = s * 3.0;
    parts.push(box(0.42, 0.05, 1.7, x - 0.35, 0.44, z, WOOD));
    parts.push(box(0.04, 0.34, 1.7, x - 0.58, 0.72, z, WOOD));
    for (const e of [-0.7, 0.7]) parts.push(box(0.4, 0.42, 0.05, x - 0.35, 0.21, z + e, STEEL));
    parts.push(box(0.3, 0.26, 0.74, x + 0.2, 0.14, z + s * 0.3, s > 0 ? 0x1f7a4c : 0x9c2f36)); // in the players' colours
    parts.push(box(0.36, 0.02, 0.4, x - 0.35, 0.476, z - s * 0.45, 0xdfe5ea));
    parts.push(patch(1.5, 2.3, x - 0.15, z));
  }
  for (const { at } of KIDS) parts.push(patch(0.85, 0.95, at[0], at[2]));
  return parts;
}
