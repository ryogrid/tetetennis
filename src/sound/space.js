// Where sounds come from, for a listener with headphones: how the two ears hear a
// place on the court. Pure sums on plain arrays, so that scripts/sound-check.mjs can
// measure them in Node; src/audio.js feeds them to the browser.
//
// The ears are those of a dummy head measured from all around (kemar.bin, made by
// scripts/hrtf/build-kemar.py; see CREDIT.md): a sound from the right reaches the left
// ear later, softer and duller, and the shape of the ear makes front and back sound
// different. design_docs/binaural-sound.md has the reasons for the numbers here.
import { WALL } from '../court/walls.js';

const { abs, asin, atan2, cos, exp, floor, hypot, max, min, round, sin, PI } = Math;
const DEG = 180 / PI;
const SOUND = 343; // m/s

/** Height of the ears, m. */
export const EARS = 1.6;
/**
 * Metres at which a sound has lost half its strength. In the open it would lose far
 * more on its way across the court (27 dB); then the opponent could not be heard.
 */
export const CARRY = 10;

/** How strong a sound `d` metres away still is, 0..1. */
export const nearness = (d, carry = CARRY) => 1 / (1 + d / carry);

/** The frequency above which the air and the ground have taken the highs, Hz. */
export const airCutoff = (d) => 18000 * exp(-d / 26);

/**
 * Direction and distance of (x, y, z) for `ear` { x, y, z, yaw }; yaw 0 looks down the
 * court (-z) and grows to the right. `az` is in degrees, 0 ahead, 90 right, 180 behind.
 */
export function bearing(ear, x, y, z) {
  const dx = x - ear.x;
  const dz = z - ear.z;
  const right = dx * cos(ear.yaw) + dz * sin(ear.yaw);
  const ahead = dx * sin(ear.yaw) - dz * cos(ear.yaw);
  const d = max(0.3, hypot(dx, y - ear.y, dz));
  const el = max(-30, min(30, asin(max(-1, min(1, (y - ear.y) / d))) * DEG)); // as far as the table goes
  // What tells left from right is kept when the height had to give way: a foot under
  // the head stays in the middle.
  const side = asin(max(-1, min(1, right / d / cos(el / DEG)))) * DEG;
  const az = ahead < -0.4 ? (side >= 0 ? 180 : -180) - side : side;
  return { az, el, d };
}

/**
 * The first answers of the four walls to a sound at (x, y, z): where each seems to come
 * from, how much later than the sound itself (s), and how strong it is.
 */
export function reflections(ear, x, y, z) {
  const direct = hypot(x - ear.x, y - ear.y, z - ear.z);
  const out = [];
  if (abs(ear.x) >= WALL.x || abs(ear.z) >= WALL.z) return out; // heard from outside
  for (const [mx, mz] of [[2 * WALL.x - x, z], [-2 * WALL.x - x, z], [x, 2 * WALL.z - z], [x, -2 * WALL.z - z]]) {
    const { az, d } = bearing(ear, mx, y, mz);
    const later = (d - direct) / SOUND;
    if (later > 0.003) out.push({ az, later, gain: nearness(d) });
  }
  return out;
}

/**
 * The spectators in eight blocks, one per channel of the crowd recordings: [x, z, y].
 * The far stand first, then the side stands from the far end to behind the player.
 */
export const BLOCKS = [
  [-5, -22, 5], [5, -22, 5],
  [-13, -11, 3], [13, -11, 3], [-13, 3, 3], [13, 3, 3], [-13, 15, 3], [13, 15, 3],
];

/**
 * Reads kemar.bin. `at(az, el, rate)` gives [left, right], the responses of the two
 * ears to a click from that direction at the sample rate `rate`.
 */
export function createEars(file) {
  const v = new DataView(file);
  const [AZ, EL, TAPS, hundreds, low, step] = [0, 1, 2, 3, 4, 5].map((i) => v.getInt16(i * 2, true));
  const n = AZ * EL;
  const arrival = (i) => v.getInt16(12 + i * 2, true) * 1e-7; // s
  const tap = (i, k) => v.getInt16(12 + n * 2 + (i * TAPS + k) * 2, true) / 8192;
  const from = hundreds * 100;
  const REACH = 8; // samples on either side that resampling looks at, at the lower rate

  /** The left ear, for a sound from table row `a` between two heights. */
  function ear(a, el, rate) {
    const h = max(0, min(EL - 1, (el - low) / step));
    const e = min(EL - 2, floor(h));
    const t = h - e;
    const [i, j] = [e * AZ + a, (e + 1) * AZ + a];
    const late = arrival(i) * (1 - t) + arrival(j) * t;
    const x = new Float32Array(TAPS);
    for (let k = 0; k < TAPS; k++) x[k] = tap(i, k) * (1 - t) + tap(j, k) * t;
    // to the wanted rate, and to an arrival between two samples; a slower rate has
    // no room for the highs
    const cut = min(1, rate / from);
    const reach = REACH / cut;
    const out = new Float32Array(Math.ceil((TAPS + 2 * reach) * rate / from + 0.0007 * rate));
    for (let s = 0; s < out.length; s++) {
      const at = (s / rate - late) * from - reach;
      let y = 0;
      for (let k = max(0, Math.ceil(at - reach)); k <= min(TAPS - 1, at + reach); k++) {
        const u = (at - k) * cut;
        y += x[k] * (abs(u) < 1e-6 ? 1 : (sin(PI * u) / (PI * u)) * cos((PI * u) / (2 * REACH)) ** 2);
      }
      out[s] = y * cut * (from / rate);
    }
    return out;
  }

  return {
    /** Degrees between two directions of the table. */
    grain: 360 / AZ,
    at(az, el, rate) {
      const a = ((round((az * AZ) / 360) % AZ) + AZ) % AZ;
      return [ear(a, el, rate), ear((AZ - a) % AZ, el, rate)];
    },
  };
}

/** The same without the table: only left and right, as a pan pot does it. */
export const plainEars = {
  grain: 5,
  at(az) {
    const p = ((sin(az / DEG) + 1) * PI) / 4;
    return [Float32Array.of(1.4 * cos(p)), Float32Array.of(1.4 * sin(p))];
  },
};
