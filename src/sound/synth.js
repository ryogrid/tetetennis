// Offline sound synthesis: every function here renders one sound into plain
// Float32Arrays. No Web Audio, no DOM, so scripts/sound-check.mjs can run and
// measure the very same sounds in Node. src/audio.js plays the results.
//
// Impacts are modelled the way they happen: a short contact force (steeper when
// the hit is harder) drives the resonances of the
// things that touch, plus the noise of felt, strings, rubber or grit rubbing.
// That is what makes a harder hit brighter and not only louder.

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

/** Small seeded generator: the same seed always gives the same sound. */
export function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------ toolkit

const samplesFor = (sec, sr) => Math.max(1, Math.round(sec * sr));

/** Adds a resonance driven by `force`; `amp` is about its peak level. */
function ring(out, force, freq, tau, amp, sr) {
  if (freq > sr * 0.45) return;
  const r = Math.exp(-1 / (tau * sr));
  const w = (TAU * freq) / sr;
  const a1 = 2 * r * Math.cos(w);
  const a2 = -r * r;
  const g = amp * Math.sin(w);
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < out.length; i++) {
    const y = a1 * y1 + a2 * y2 + (i < force.length ? force[i] * g : 0);
    y2 = y1; y1 = y;
    out[i] += y;
  }
}

/**
 * Contact force: it jumps up and lets go with time constant `tau`, scaled to
 * unit area. Resonances well above 1 / (2 pi tau) are hardly excited.
 */
function contact(tau, sr) {
  const n = Math.max(3, samplesFor(tau * 9, sr));
  const f = new Float32Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) { const t = (i + 0.5) / (tau * sr); f[i] = t * Math.exp(-t); sum += f[i]; }
  for (let i = 0; i < n; i++) f[i] /= sum;
  return f;
}

/** In-place biquad. type: 'low' | 'high' | 'band' (0 dB peak). */
function filter(x, type, freq, q, sr) {
  const w = (TAU * clamp(freq, 10, sr * 0.45)) / sr;
  const c = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  let b0; let b1; let b2;
  if (type === 'low') { b1 = 1 - c; b0 = b1 / 2; b2 = b0; }
  else if (type === 'high') { b1 = -(1 + c); b0 = -b1 / 2; b2 = b0; }
  else { b0 = alpha; b1 = 0; b2 = -alpha; }
  const a0 = 1 + alpha;
  const a1 = (-2 * c) / a0;
  const a2 = (1 - alpha) / a0;
  b0 /= a0; b1 /= a0; b2 /= a0;
  let x1 = 0; let x2 = 0; let y1 = 0; let y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    const y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = v; y2 = y1; y1 = y;
    x[i] = y;
  }
  return x;
}

/**
 * Adds a burst of noise between `lo` and `hi` Hz: it rises over `attack` and
 * dies away with time constant `tau`. `amp` is about its RMS level at the top.
 */
function burst(out, { at = 0, attack = 0.0005, hold = 0, tau, lo, hi, amp }, rng, sr) {
  const start = samplesFor(at, sr) - (at === 0 ? 1 : 0);
  const n = Math.min(out.length - start, samplesFor(attack + hold + tau * 7, sr));
  if (n <= 0) return;
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = rng() * 2 - 1;
  filter(x, 'high', lo, 0.7, sr);
  filter(x, 'low', hi, 0.7, sr);
  // keep the level the same whatever the bandwidth
  const g = amp * Math.sqrt(3) * Math.sqrt((sr * 0.5) / Math.max(200, hi - lo));
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const e = t < attack ? t / attack : t < attack + hold ? 1 : Math.exp(-(t - attack - hold) / tau);
    out[start + i] += x[i] * e * g;
  }
}

/** Removes the offset, fades the last few ms and scales the peak to `peak`. */
function finish(x, peak, sr) {
  filter(x, 'high', 35, 0.7, sr);
  const f = Math.min(x.length, samplesFor(0.012, sr));
  for (let i = 0; i < f; i++) x[x.length - 1 - i] *= i / f;
  let m = 0;
  for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i]));
  if (m > 0) for (let i = 0; i < x.length; i++) x[i] *= peak / m;
  return x;
}

// ------------------------------------------------------------------- racket

// pitch: how the shot type shifts the string bed; brush: strings sliding over
// the felt; body: how much of the frame and the arm behind it is heard.
const SHOTS = {
  flat: { pitch: 1.0, brush: 0.0, body: 1.0 },
  topspin: { pitch: 1.04, brush: 0.55, body: 0.8 },
  slice: { pitch: 0.95, brush: 0.75, body: 0.55 },
  lob: { pitch: 0.93, brush: 0.2, body: 0.6 },
  drop: { pitch: 0.9, brush: 0.35, body: 0.3 },
  serve: { pitch: 1.06, brush: 0.15, body: 1.15 },
};
export const SHOT_TYPES = Object.keys(SHOTS);

// String-bed modes (a tensioned membrane), relative to its fundamental.
const STRING_MODES = [[1, 0.85], [1.59, 0.85], [2.14, 0.7], [2.3, 0.6], [2.92, 0.6], [3.6, 0.5], [4.6, 0.4]];

/**
 * Ball on racket: a crack, then the string bed ringing over the thump of the
 * frame. `power` 0..1; `mishit` = caught on the frame. `recording` is an
 * optional real racket hit at the same sample rate: its first strike is laid
 * over the synthesis, which adds the crack, the ring and the variation.
 */
export function renderHit(type, power, { sr, seed = 1, mishit = false, recording = null }) {
  const rng = makeRng(seed);
  const s = SHOTS[type] || SHOTS.flat;
  const out = new Float32Array(samplesFor(0.42, sr));
  const vary = (d) => 1 + (rng() - 0.5) * 2 * d;
  const push = contact(lerp(0.00034, 0.00015, power), sr);
  const clean = 1 - s.brush * 0.45; // brushing across the ball dulls crack and ring

  const f0 = 590 * s.pitch * vary(0.03);
  const strings = (mishit ? 0.25 : 1.4 * clean) * lerp(0.92, 1, power);
  const tau = mishit ? 0.02 : lerp(0.036, 0.05, power) * lerp(0.75, 1, clean);
  for (const [ratio, amp] of STRING_MODES) {
    ring(out, push, f0 * ratio * vary(0.012), tau / ratio ** 0.6, amp * strings * vary(0.25), sr);
  }
  // hoop and shaft: bending of the frame, felt as the weight of the hit
  const frame = (mishit ? 0.9 : 0.42 * s.body) * lerp(0.7, 1.1, power);
  ring(out, push, 152 * vary(0.04), 0.03, frame * (mishit ? 0.45 : 1), sr);
  ring(out, push, 410 * vary(0.03), 0.018, frame * 0.5, sr);
  if (mishit) {
    ring(out, push, 870 * vary(0.05), 0.02, 1.4, sr);
    ring(out, push, 1490 * vary(0.05), 0.013, 2.2, sr);
    ring(out, push, 2380 * vary(0.05), 0.008, 3.2, sr);
  }
  // the crack of felt meeting strings: over in 2 ms, brighter the harder the hit
  const crack = mishit ? 0.8 : clean;
  burst(out, { tau: 0.0016, lo: 1800, hi: lerp(5000, 9000, power), amp: lerp(0.3, 1.35, power) * crack }, rng, sr);
  burst(out, { tau: 0.0035, lo: 900, hi: lerp(4000, 8000, power), amp: lerp(0.18, 0.4, power) }, rng, sr);
  burst(out, { at: 0.002, tau: 0.012, lo: 2500, hi: 9000, amp: lerp(0.03, 0.06, power) }, rng, sr);
  if (s.brush > 0 && !mishit) {
    burst(out, { attack: 0.003, hold: 0.002, tau: 0.009, lo: 1800, hi: 7000, amp: 0.16 * s.brush }, rng, sr);
  }

  finish(out, 1, sr);
  if (recording && recording.length) {
    const start = onset(recording);
    const rate = s.pitch * vary(0.03) * (mishit ? 0.86 : 1);
    const take = samplesFor(0.058, sr); // a second knock follows 70 ms in: leave it out
    const real = new Float32Array(out.length);
    for (let i = 0; i < real.length; i++) {
      const p = start + i * rate;
      const j = Math.floor(p);
      if (j + 1 >= recording.length || i * rate >= take) break;
      const left = (take - i * rate) / take;
      real[i] = lerp(recording[j], recording[j + 1], p - j) * Math.min(1, left * 2.5);
    }
    // a touch shot does not excite the highs the recording has, and its boom
    // would cover the ring
    if (mishit) filter(real, 'low', 1600, 0.7, sr);
    else {
      filter(real, 'low', lerp(4200, 15000, power), 0.7, sr);
      filter(real, 'high', 260, 0.7, sr);
    }
    let m = 1e-6;
    for (const v of real) m = Math.max(m, Math.abs(v));
    const g = (mishit ? 0.35 : 0.5) / m;
    for (let i = 0; i < out.length; i++) out[i] = out[i] * 0.75 + real[i] * g;
  }
  return finish(out, 1, sr);
}

/** First sample of a recording that rises clearly out of its silence. */
function onset(x) {
  let m = 0;
  for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i]));
  for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > m * 0.3) return Math.max(0, i - 24);
  return 0;
}

// --------------------------------------------------------------- ball, court

/** Ball on court. A hollow rubber shell: a short "pock", not a drum. */
export function renderBounce(surface, power, { sr, seed = 1 }) {
  const rng = makeRng(seed);
  const vary = (d) => 1 + (rng() - 0.5) * 2 * d;
  const out = new Float32Array(samplesFor(0.2, sr));
  const soft = surface === 'grass' ? 1 : surface === 'clay' ? 0.6 : 0;
  const push = contact(lerp(0.0005, 0.00026, power) * lerp(1, 2.4, soft), sr);
  const damp = lerp(1, 0.6, soft);
  const shell = lerp(1, 0.45, soft);
  ring(out, push, 178 * vary(0.05), 0.013 * damp, 0.55, sr); // the ball squashing
  ring(out, push, 365 * vary(0.05), 0.013 * damp, 1.5 * shell, sr); // shell and the air inside
  ring(out, push, 610 * vary(0.05), 0.01 * damp, 2.2 * shell, sr);
  ring(out, push, 1080 * vary(0.05), 0.0065 * damp, 3.6 * shell, sr);
  // felt slapping the surface
  const hi = surface === 'hard' ? lerp(3200, 7500, power) : surface === 'clay' ? 2600 : 1500;
  burst(out, { tau: 0.0035, lo: 500, hi, amp: lerp(0.16, 0.5, power) * lerp(1, 0.6, soft) }, rng, sr);
  if (surface === 'hard') { // felt skidding on the painted grit
    burst(out, { at: 0.001, attack: 0.002, tau: 0.009, lo: 2200, hi: 8000, amp: 0.14 * power }, rng, sr);
  } else if (surface === 'clay') { // loose brick dust
    burst(out, { at: 0.002, attack: 0.004, tau: 0.03, lo: 1500, hi: 6000, amp: 0.06 * power }, rng, sr);
  } else {
    burst(out, { at: 0.002, attack: 0.005, tau: 0.022, lo: 700, hi: 4000, amp: 0.05 * power }, rng, sr);
  }
  return finish(out, 1, sr);
}

/** Energy every wall sound is brought to, so that the gain alone sets the loudness. */
const WALL_ENERGY = 0.0055; // mean square over its first 0.1 s

/**
 * Ball into the padded wall behind the players: a "don". The board's own modes
 * are low; the body modes and the slap of the felt carry it on small speakers.
 */
export function renderWall(power, { sr, seed = 1 }) {
  const rng = makeRng(seed);
  const vary = (d) => 1 + (rng() - 0.5) * 2 * d;
  const out = new Float32Array(samplesFor(0.55, sr));
  const push = contact(lerp(0.0007, 0.0004, power), sr);
  for (const [f, tau, amp] of [
    [74, 0.08, 0.65], [112, 0.07, 0.85], [168, 0.06, 0.95], // the board
    [252, 0.05, 1.25], [378, 0.042, 1.6], [524, 0.035, 2.4], [760, 0.022, 2.3], // what is behind it
  ]) ring(out, push, f * vary(0.04), tau * vary(0.1), amp * vary(0.1), sr);
  burst(out, { attack: 0.0012, tau: 0.007, lo: 350, hi: lerp(1500, 2600, power), amp: lerp(0.4, 0.62, power) }, rng, sr);
  burst(out, { at: 0.006, attack: 0.01, tau: 0.045, lo: 120, hi: 700, amp: 0.07 }, rng, sr); // panels rattling after
  finish(out, 1, sr);
  const n = samplesFor(0.1, sr);
  let e = 0;
  for (let i = 0; i < n; i++) e += out[i] * out[i];
  const g = Math.sqrt(WALL_ENERGY / (e / n));
  for (let i = 0; i < out.length; i++) out[i] *= g;
  return out;
}

/** Loudness of a wall hit at `v` m/s straight into it. */
export function wallGain(v) {
  return v < 1 ? 0 : 0.06 + 0.95 * Math.min(1, v / 28) ** 1.15;
}

/**
 * Ball into the net. `tape` = it clipped the band at the top: a dry slap and a
 * shiver of the cable. Otherwise the mesh swallows it: a soft thump, then the
 * cords rustling as they swing back.
 */
export function renderNet(tape, power, { sr, seed = 1 }) {
  const rng = makeRng(seed);
  const vary = (d) => 1 + (rng() - 0.5) * 2 * d;
  const out = new Float32Array(samplesFor(tape ? 0.45 : 0.6, sr));
  if (tape) {
    const push = contact(0.0004, sr);
    ring(out, push, 236 * vary(0.05), 0.016, 0.8, sr);
    ring(out, push, 520 * vary(0.06), 0.012, 1.7, sr);
    ring(out, push, 1130 * vary(0.06), 0.007, 2.4, sr);
    burst(out, { tau: 0.005, lo: 600, hi: lerp(3500, 6500, power), amp: 0.5 }, rng, sr);
    // the steel cable inside the band
    for (let h = 1; h <= 6; h++) ring(out, push, 71 * h * vary(0.01), 0.09 / h ** 0.6, 0.1, sr);
  } else {
    const push = contact(0.0012, sr);
    ring(out, push, 104 * vary(0.06), 0.03, 0.35, sr);
    ring(out, push, 188 * vary(0.06), 0.025, 0.8, sr);
    ring(out, push, 330 * vary(0.06), 0.018, 1.1, sr);
    burst(out, { attack: 0.006, hold: 0.006, tau: 0.028, lo: 250, hi: lerp(1300, 2300, power), amp: 0.3 }, rng, sr);
    for (let h = 1; h <= 4; h++) ring(out, push, 64 * h * vary(0.015), 0.08 / h ** 0.5, 0.08, sr);
  }
  // knots and cords ticking against each other, thinning out as the net settles
  const ticks = tape ? 16 : 46;
  for (let i = 0; i < ticks; i++) {
    const at = 0.008 + (tape ? 0.2 : 0.38) * rng() ** 1.7;
    const f = lerp(900, 3800, rng() ** 1.4);
    burst(out, { at, attack: 0.0008, tau: lerp(0.0015, 0.006, rng()), lo: f * 0.7, hi: f * 1.5, amp: 0.075 * Math.exp(-at * 6) * (0.3 + rng()) }, rng, sr);
  }
  return finish(out, 1, sr);
}

// -------------------------------------------------------------------- shoes

function shoe(out, { at, weight, heel, surface }, rng, sr) {
  const vary = (d) => 1 + (rng() - 0.5) * 2 * d;
  const hard = surface === 'hard';
  const a = samplesFor(at, sr);
  const part = out.subarray(Math.min(a, out.length - 1));
  // the body's weight arriving through a cushioned sole
  const push = contact(lerp(0.0013, 0.0007, weight) * (heel ? 1 : 1.25), sr);
  ring(part, push, 74 * vary(0.1), 0.02, 0.4 * weight, sr);
  ring(part, push, 142 * vary(0.1), 0.015, 0.6 * weight, sr);
  ring(part, push, 290 * vary(0.12), 0.01, (hard ? 1.5 : 0.7) * weight, sr);
  ring(part, push, 560 * vary(0.12), 0.006, (hard ? 1.9 : 0.5) * weight, sr);
  // the tread slapping down
  burst(out, { at: at + 0.001, attack: 0.0015, tau: hard ? 0.007 : 0.012, lo: 300, hi: hard ? lerp(1900, 3400, weight) : 1300, amp: lerp(0.13, 0.34, weight) }, rng, sr);
}

/** One running or walking step: heel or forefoot down, then a little scuff. */
export function renderStep(surface, power, { sr, seed = 1 }) {
  const rng = makeRng(seed);
  const out = new Float32Array(samplesFor(0.2, sr));
  shoe(out, { at: 0, weight: lerp(0.25, 0.8, power), heel: power < 0.6, surface }, rng, sr);
  // the forefoot follows the heel, sooner the faster the run
  shoe(out, { at: lerp(0.062, 0.022, power) * (0.85 + rng() * 0.3), weight: lerp(0.15, 0.3, rng()), heel: false, surface }, rng, sr);
  const scuff = surface === 'hard' ? [1800, 6500, 0.018, 0.05] : surface === 'clay' ? [900, 5000, 0.04, 0.1] : [500, 3200, 0.03, 0.06];
  burst(out, { at: 0.006, attack: 0.008, tau: scuff[2] * (0.7 + rng() * 0.6), lo: scuff[0], hi: scuff[1], amp: scuff[3] * lerp(0.5, 1.1, power) }, rng, sr);
  return finish(out, 1, sr);
}

/** Landing from a jump: both feet a moment apart, knees taking the weight. */
export function renderLanding(surface, power, { sr, seed = 1 }) {
  const rng = makeRng(seed);
  const out = new Float32Array(samplesFor(0.32, sr));
  const gap = lerp(0.02, 0.045, rng());
  shoe(out, { at: 0, weight: lerp(0.6, 1, power), heel: false, surface }, rng, sr);
  shoe(out, { at: gap, weight: lerp(0.7, 1, power), heel: true, surface }, rng, sr);
  shoe(out, { at: gap + 0.05 + rng() * 0.02, weight: 0.3, heel: true, surface }, rng, sr); // heels settle
  const [lo, hi] = surface === 'hard' ? [1500, 6000] : surface === 'clay' ? [800, 4500] : [500, 3000];
  burst(out, { at: gap, attack: 0.012, tau: 0.035, lo, hi, amp: 0.09 }, rng, sr);
  return finish(out, 1, sr);
}

/**
 * Rubber sole gripping a hard court as the player brakes or turns: the sole
 * sticks and slips many hundred times a second, never quite evenly.
 */
export function renderSqueak({ sr, seed = 1 }) {
  const rng = makeRng(seed);
  const dur = lerp(0.07, 0.17, rng());
  const out = new Float32Array(samplesFor(dur + 0.03, sr));
  const f0 = lerp(880, 1420, rng());
  const bend = lerp(-0.18, 0.28, rng());
  let ph = 0;
  let wob = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / sr;
    const u = Math.min(1, t / dur);
    wob += (rng() * 2 - 1 - wob) * 0.02;
    ph += (TAU * f0 * (1 + bend * u + 0.5 * wob)) / sr;
    const e = Math.min(1, t / 0.008) * (1 - u) ** 0.6 * (0.7 + 3 * Math.abs(wob));
    const h = Math.sin(ph) + 0.55 * Math.sin(2 * ph + 0.4) + 0.4 * Math.sin(3 * ph + 1.1) + 0.2 * Math.sin(4 * ph);
    out[i] = h * e;
  }
  burst(out, { attack: 0.01, hold: dur * 0.5, tau: 0.02, lo: 1500, hi: 6000, amp: 0.2 }, rng, sr);
  return finish(out, 1, sr);
}

/** A diving player coming down: chest and hip, then the forearms, then a scrape of cloth. */
export function renderFall({ sr, seed = 1 }) {
  const rng = makeRng(seed);
  const vary = (d) => 1 + (rng() - 0.5) * 2 * d;
  const out = new Float32Array(samplesFor(0.6, sr));
  for (const [at, w] of [[0, 1], [0.035 + rng() * 0.02, 0.55]]) {
    const part = out.subarray(samplesFor(at, sr));
    const push = contact(0.006, sr);
    ring(part, push, 62 * vary(0.08), 0.045, 1.1 * w, sr);
    ring(part, push, 118 * vary(0.08), 0.03, 1.0 * w, sr);
    ring(part, push, 235 * vary(0.1), 0.018, 0.7 * w, sr);
    burst(out, { at, attack: 0.004, tau: 0.02, lo: 200, hi: 1000, amp: 0.2 * w }, rng, sr);
  }
  burst(out, { at: 0.05, attack: 0.03, hold: 0.09, tau: 0.07, lo: 700, hi: 3200, amp: 0.06 }, rng, sr);
  return finish(out, 1, sr);
}

/** Sliding stop on clay: grit under the sole, slowing down. */
export function renderSlide({ sr, seed = 1 }) {
  const rng = makeRng(seed);
  const out = new Float32Array(samplesFor(0.5, sr));
  burst(out, { attack: 0.05, hold: 0.12, tau: 0.09, lo: 500, hi: 2600, amp: 0.3 }, rng, sr);
  burst(out, { attack: 0.03, hold: 0.06, tau: 0.07, lo: 2000, hi: 7000, amp: 0.16 }, rng, sr);
  for (let i = 0; i < 60; i++) { // single grains
    const at = 0.02 + 0.32 * rng();
    burst(out, { at, tau: 0.0012, lo: 1500, hi: 7000, amp: 0.25 * rng() * (1 - at * 2) }, rng, sr);
  }
  return finish(out, 1, sr);
}

/** The ball leaving the hand for the toss: skin and felt, barely there. */
export function renderToss({ sr, seed = 1 }) {
  const rng = makeRng(seed);
  const out = new Float32Array(samplesFor(0.14, sr));
  burst(out, { attack: 0.03, tau: 0.02, lo: 700, hi: 3500, amp: 0.2 }, rng, sr);
  burst(out, { at: 0.03, attack: 0.002, tau: 0.004, lo: 300, hi: 1400, amp: 0.12 }, rng, sr);
  return finish(out, 1, sr);
}

// ------------------------------------------------------------------- voices
//
// The crowd takes tens of milliseconds to render, so those functions are
// generators: they pause every few milliseconds of work and return [left, right].

// first three formants (Hz) of the vowels a crowd or a player makes
const VOWELS = {
  ah: [760, 1220, 2550],
  oh: [470, 840, 2450],
  oo: [340, 800, 2300],
  uh: [600, 1130, 2450],
};

/**
 * One voice into L/R. `pitch(u)` gives Hz and `level(u)` the loudness over the
 * voice's own 0..1; the vowel glides from `from` to `to`.
 */
function voice(L, R, { at, dur, pitch, level, from, to, size = 1, breath = 0.25, pan = 0, gain = 1 }, rng, sr) {
  const start = samplesFor(at, sr);
  const n = Math.min(L.length - start, samplesFor(dur, sr));
  if (n <= 0) return;
  const a = VOWELS[from];
  const b = VOWELS[to];
  const gl = gain * Math.cos(((pan + 1) * Math.PI) / 4);
  const gr = gain * Math.sin(((pan + 1) * Math.PI) / 4);
  const vib = 4.5 + rng() * 1.5;
  const vib0 = rng() * TAU;
  const y1 = [0, 0, 0]; const y2 = [0, 0, 0];
  const A1 = [0, 0, 0]; const A2 = [0, 0, 0]; const G = [0, 0, 0];
  let ph = rng();
  let jit = 0;
  let tilt = 0;
  for (let i = 0; i < n; i++) {
    const u = i / n;
    if (i % 32 === 0) {
      jit += (rng() * 2 - 1 - jit) * 0.15;
      for (let k = 0; k < 3; k++) {
        const f = lerp(a[k], b[k], u) * size;
        const r = Math.exp((-Math.PI * (70 + k * 45)) / sr);
        A1[k] = 2 * r * Math.cos((TAU * f) / sr);
        A2[k] = -r * r;
        G[k] = (1 - r) * [1, 0.7, 0.35][k];
      }
    }
    const t = i / sr;
    ph += (pitch(u) * (1 + 0.012 * Math.sin(TAU * vib * t + vib0) + 0.02 * jit)) / sr;
    if (ph >= 1) ph -= 1;
    // glottal flow: opens slowly, closes fast
    const glottal = ph < 0.6 ? Math.sin((Math.PI * ph) / 1.2) ** 2 : ph < 0.72 ? 1 - (ph - 0.6) / 0.12 : 0;
    const air = (rng() * 2 - 1) * breath;
    const src = glottal * (1 + air) - 0.35 + air * 0.5;
    const d = src - tilt; tilt = src * 0.92 + tilt * 0.08; // lip radiation
    let y = 0;
    for (let k = 0; k < 3; k++) {
      const v = A1[k] * y1[k] + A2[k] * y2[k] + (d + src * 0.12) * G[k];
      y2[k] = y1[k]; y1[k] = v;
      y += v;
    }
    const e = level(u);
    L[start + i] += y * e * gl;
    R[start + i] += y * e * gr;
  }
}

/** Player's effort: a short breath pushed out, half voiced. */
export function renderGrunt(power, { sr, seed = 1 }) {
  const rng = makeRng(seed);
  const out = new Float32Array(samplesFor(0.42, sr));
  const spare = new Float32Array(out.length);
  const f = lerp(135, 190, rng()) * lerp(0.95, 1.15, power);
  const dur = lerp(0.2, 0.34, power);
  voice(out, spare, {
    at: 0, dur, from: 'uh', to: rng() < 0.5 ? 'ah' : 'oh', breath: 0.6, pan: -1,
    pitch: (u) => f * (u < 0.15 ? lerp(0.85, 1.12, u / 0.15) : lerp(1.12, 0.78, (u - 0.15) / 0.85)),
    level: (u) => Math.min(1, u / 0.08) * (1 - u) ** 1.4,
  }, rng, sr);
  let m = 1e-6;
  for (const v of out) m = Math.max(m, Math.abs(v));
  for (let i = 0; i < out.length; i++) out[i] /= m;
  burst(out, { at: dur * 0.35, attack: 0.05, hold: 0.04, tau: 0.05, lo: 700, hi: 4000, amp: 0.05 }, rng, sr);
  return finish(out, 1, sr);
}

function finishStereo(L, R, peak) {
  let m = 1e-9;
  for (let i = 0; i < L.length; i++) m = Math.max(m, Math.abs(L[i]), Math.abs(R[i]));
  for (let i = 0; i < L.length; i++) { L[i] *= peak / m; R[i] *= peak / m; }
  return [L, R];
}

/**
 * Applause: many people, each clapping at a pace of their own, starting and
 * stopping when they feel like it. `eager` 0..1 = how many, how fast, how long.
 */
export function* renderApplause(eager, { sr, seed = 1 }) {
  const rng = makeRng(seed);
  const len = lerp(1.9, 3.4, eager);
  const L = new Float32Array(samplesFor(len, sr));
  const R = new Float32Array(L.length);
  // a clap is an air pop between two palms: cupped hands low, flat hands high
  const claps = [];
  for (let i = 0; i < 28; i++) {
    const c = new Float32Array(samplesFor(0.05, sr));
    const f = lerp(750, 2300, rng());
    burst(c, { attack: 0.0006, tau: lerp(0.0035, 0.008, rng()), lo: f * 0.65, hi: f * 1.6, amp: 1 }, rng, sr);
    burst(c, { tau: 0.0018, lo: 2500, hi: 7000, amp: 0.35 * rng() }, rng, sr);
    claps.push(c);
  }
  const people = Math.round(lerp(38, 95, eager));
  for (let p = 0; p < people; p++) {
    const pan = rng() * 1.7 - 0.85;
    const near = 0.18 + 0.82 * rng() ** 3;
    const gl = near * Math.cos(((pan + 1) * Math.PI) / 4);
    const gr = near * Math.sin(((pan + 1) * Math.PI) / 4);
    const gap = lerp(0.19, 0.31, rng());
    const mine = claps[Math.floor(rng() * claps.length)];
    const stop = len * lerp(0.45, 0.97, rng());
    for (let t = 0.05 + 0.4 * rng() ** 1.5; t < stop; t += gap * (0.9 + 0.2 * rng())) {
      const fade = Math.min(1, (stop - t) / 0.5) * (0.75 + 0.5 * rng());
      const s = samplesFor(t, sr);
      for (let i = 0; i < mine.length && s + i < L.length; i++) {
        L[s + i] += mine[i] * gl * fade;
        R[s + i] += mine[i] * gr * fade;
      }
    }
    if (p % 8 === 7) yield;
  }
  return finishStereo(L, R, 1);
}

/** When the stands clap in time before a big point (s): slowly, then faster. */
export const CLAPS = (() => {
  const at = [];
  for (let t = 0.1, gap = 0.52; t < 2.9; t += gap, gap = Math.max(0.24, gap * 0.9)) at.push(t);
  return at;
})();
export function* renderClapAlong({ sr, seed = 1 }) {
  const rng = makeRng(seed);
  const L = new Float32Array(samplesFor(3.2, sr));
  const R = new Float32Array(L.length);
  for (let p = 0; p < 70; p++) {
    const pan = rng() * 1.7 - 0.85;
    const near = 0.18 + 0.82 * rng() ** 3;
    const gl = near * Math.cos(((pan + 1) * Math.PI) / 4);
    const gr = near * Math.sin(((pan + 1) * Math.PI) / 4);
    const c = new Float32Array(samplesFor(0.05, sr));
    const f = lerp(750, 2300, rng());
    burst(c, { attack: 0.0006, tau: lerp(0.0035, 0.008, rng()), lo: f * 0.65, hi: f * 1.6, amp: 1 }, rng, sr);
    const joins = rng() ** 2 * 1.2; // not everybody from the first clap on
    const off = 0.02 * rng() + 0.03 * rng() * rng();
    for (const beat of CLAPS) {
      if (beat < joins) continue;
      const s = samplesFor(beat + off + 0.012 * rng(), sr);
      const v = 0.8 + 0.4 * rng();
      for (let i = 0; i < c.length && s + i < L.length; i++) { L[s + i] += c[i] * gl * v; R[s + i] += c[i] * gr * v; }
    }
    if (p % 8 === 7) yield;
  }
  return finishStereo(L, R, 1);
}

/** The stands reacting together. kind: 'groan' | 'cheer' | 'ooh'. */
export function* renderCrowdVoices(kind, { sr, seed = 1 }) {
  const rng = makeRng(seed);
  const len = kind === 'cheer' ? 1.7 : 1.35;
  const L = new Float32Array(samplesFor(len, sr));
  const R = new Float32Array(L.length);
  const shape = {
    groan: { from: 'oh', to: 'oo', bend: [1.08, 0.74], rise: 0.22 },
    cheer: { from: 'uh', to: 'ah', bend: [1.0, 1.22], rise: 0.18 },
    ooh: { from: 'oo', to: 'oh', bend: [0.92, 1.16], rise: 0.3 },
  }[kind] || null;
  if (!shape) return finishStereo(L, R, 1);
  for (let i = 0; i < 26; i++) {
    const high = rng() < 0.45;
    const f = (high ? lerp(185, 265, rng()) : lerp(98, 150, rng())) * (kind === 'cheer' ? 1.35 : 1);
    const wide = 0.9 + rng() * 0.25;
    voice(L, R, {
      at: 0.2 * rng() ** 1.3, dur: len * lerp(0.5, 0.82, rng()), from: shape.from, to: shape.to,
      size: high ? 1.14 : lerp(0.95, 1.04, rng()), breath: 0.5, pan: rng() * 1.6 - 0.8, gain: 0.25 + 0.75 * rng() ** 2,
      pitch: (u) => f * lerp(shape.bend[0], shape.bend[1] * wide, u),
      level: (u) => Math.min(1, u / shape.rise) * Math.min(1, (1 - u) / 0.5) ** 1.3,
    }, rng, sr);
    yield;
  }
  // heard across a court: the highs are gone
  filter(L, 'high', 90, 0.7, sr); filter(R, 'high', 90, 0.7, sr);
  filter(L, 'low', 3000, 0.6, sr); filter(R, 'low', 3000, 0.6, sr);
  return finishStereo(L, R, 1);
}

/**
 * The stands between points: people talking somewhere, no word to be made out.
 * Loops without a seam.
 */
export function* renderMurmur({ sr, seed = 1, sec = 7 }) {
  const rng = makeRng(seed);
  const lap = samplesFor(0.8, sr);
  const n = samplesFor(sec, sr);
  const L = new Float32Array(n + lap);
  const R = new Float32Array(n + lap);
  const names = Object.keys(VOWELS);
  for (let p = 0; p < 13; p++) {
    const f = rng() < 0.45 ? lerp(180, 235, rng()) : lerp(95, 140, rng());
    const pan = rng() * 1.8 - 0.9;
    const gain = 0.3 + 0.7 * rng();
    let t = rng() * 0.8;
    while (t < sec + 0.8) { // phrases of syllables, then a pause to listen
      const left = 3 + Math.floor(rng() * 9);
      for (let k = 0; k < left; k++) {
        const d = lerp(0.1, 0.24, rng());
        const tone = f * lerp(1.12, 0.9, k / left) * (0.94 + rng() * 0.12);
        voice(L, R, {
          at: t, dur: d, from: names[Math.floor(rng() * 4)], to: names[Math.floor(rng() * 4)], breath: 0.3, pan, gain,
          pitch: () => tone, level: (u) => Math.sin(Math.PI * u) ** 0.8,
        }, rng, sr);
        t += d * (0.95 + rng() * 0.3);
      }
      t += lerp(0.3, 1.9, rng());
      yield;
    }
  }
  const air = [new Float32Array(L.length), new Float32Array(L.length)];
  for (const a of air) {
    let y = 0;
    for (let i = 0; i < a.length; i++) { y = y * 0.97 + (rng() * 2 - 1) * 0.03; a[i] = y; }
  }
  filter(L, 'high', 90, 0.7, sr); filter(R, 'high', 90, 0.7, sr);
  filter(L, 'low', 950, 0.6, sr); filter(R, 'low', 950, 0.6, sr);
  finishStereo(L, R, 1);
  const loop = [L, R].map((x, c) => {
    const o = new Float32Array(n);
    for (let i = 0; i < n; i++) o[i] = x[i] + air[c][i] * 0.7;
    // equal-power join of the spare end over the start
    for (let i = 0; i < lap; i++) {
      const w = i / lap;
      o[i] = o[i] * Math.sqrt(w) + (x[n + i] + air[c][n + i] * 0.7) * Math.sqrt(1 - w);
    }
    return o;
  });
  return finishStereo(loop[0], loop[1], 1);
}

/**
 * Impulse response of the stadium for a sound at one end of the court, heard
 * from behind the near baseline. The delays follow from the walls: a hit at the
 * near end comes back from the wall behind, the sides, the far wall and the far
 * stand; one at the far end already passed them on its way.
 */
export function renderCourtEcho({ sr, seed = 1, far = false }) {
  const slaps = far
    ? [[0.02, 0.8], [0.033, 0.7], [0.036, 0.6], [0.062, 0.35]]
    : [[0.035, 0.8], [0.06, 0.6], [0.078, 0.45], [0.185, 0.6], [0.21, 0.4]];
  const rng = makeRng(seed);
  const out = [];
  for (let c = 0; c < 2; c++) {
    const x = new Float32Array(samplesFor(1.3, sr));
    let y = 0;
    for (let i = 0; i < x.length; i++) {
      const t = i / sr;
      const open = Math.exp(-t * 4); // the tail loses its highs as it dies
      y += (rng() * 2 - 1 - y) * lerp(0.08, 0.6, open);
      // 60 dB down after 1.4 s
      x[i] = t < 0.02 ? 0 : y * Math.exp(-t / 0.2) * 0.42 * Math.min(1, (t - 0.02) / 0.05);
    }
    for (const [at, g] of slaps) {
      const s = samplesFor(at * (0.97 + rng() * 0.06), sr);
      for (let i = 0; i < 60 && s + i < x.length; i++) x[s + i] += (rng() * 2 - 1) * g * 1.5 * Math.exp(-i / 11);
    }
    let e = 0;
    for (const v of x) e += v * v;
    out.push(x.map((v) => v / Math.sqrt(e))); // unit energy: the send gain is the wet level
  }
  return out;
}
