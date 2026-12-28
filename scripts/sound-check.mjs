#!/usr/bin/env node
// Headless check of the synthesized sound effects (no browser, no Web Audio):
//
//   node scripts/sound-check.mjs              (npm run sound:check)
//   node scripts/sound-check.mjs --wav DIR    also writes every sound as a WAV
//
// Renders every sound the way src/audio.js does and verifies that it is clean
// (finite, no offset, no click at the end), that it starts at once, lasts as
// long as the real thing and has its weight in the right part of the spectrum,
// that a ball struck or bouncing harder is brighter, and that variants differ.
// Hits are also measured as they are heard, with the bundled recording laid over
// them, if ffmpeg is there to decode it. For the wall behind the players it checks
// that the loudness follows the speed of the ball. Last, it measures what the two
// ears hear from around the court (src/sound/space.js).
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import * as synth from '../src/sound/synth.js';
import * as space from '../src/sound/space.js';

const SR = 48000;
const SOUND_M_S = 343;
const wavDir = process.argv.includes('--wav') ? process.argv[process.argv.indexOf('--wav') + 1] : null;
if (wavDir) mkdirSync(wavDir, { recursive: true });

const problems = [];
const check = (ok, text) => { if (!ok) problems.push(text); };

function drain(gen) {
  for (;;) { const { done, value } = gen.next(); if (done) return value; }
}

/** Energy per band (0..1) and spectral centroid, from a plain DFT on a log grid. */
function spectrum(x, sr) {
  const bins = [];
  for (let f = 50; f < Math.min(12000, sr * 0.45); f *= 1.03) {
    const w = (2 * Math.PI * f) / sr;
    let re = 0; let im = 0;
    for (let i = 0; i < x.length; i++) { re += x[i] * Math.cos(w * i); im += x[i] * Math.sin(w * i); }
    bins.push([f, (re * re + im * im) * f]); // times f: equal steps in log frequency
  }
  const all = bins.reduce((s, b) => s + b[1], 0);
  return {
    band: (lo, hi) => bins.reduce((s, [f, e]) => s + (f >= lo && f < hi ? e : 0), 0) / all,
    centroid: bins.reduce((s, [f, e]) => s + f * e, 0) / all,
  };
}

function wav(name, channels, sr) {
  const n = channels[0].length;
  const c = channels.length;
  const b = Buffer.alloc(44 + n * c * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * c * 2, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(c, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * c * 2, 28); b.writeUInt16LE(c * 2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n * c * 2, 40);
  for (let i = 0; i < n; i++) for (let k = 0; k < c; k++) b.writeInt16LE(Math.round(channels[k][i] * 32000), 44 + (i * c + k) * 2);
  writeFileSync(join(wavDir, `${name}.wav`), b);
}

/** Checks one sound. `ms`: when 90 % of its energy is over; `within`: main band. */
function sound(name, channels, sr, { ms, within, start = 12 }) {
  if (wavDir) wav(name, channels, sr);
  const x = channels[0];
  let peak = 0; let sum = 0; let energy = 0;
  for (const v of x) { peak = Math.max(peak, Math.abs(v)); sum += v; energy += v * v; }
  if (!Number.isFinite(sum)) { problems.push(`${name}: not finite`); return null; }
  let acc = 0; let end = 0; let on = -1;
  for (let i = 0; i < x.length; i++) {
    acc += x[i] * x[i];
    if (on < 0 && Math.abs(x[i]) > peak * 0.2) on = i;
    if (acc < energy * 0.9) end = i;
  }
  const s = spectrum(x, sr);
  const row = { name, start: (on / sr) * 1000, end: (end / sr) * 1000, centroid: s.centroid, share: s.band(...within) };
  check(peak > 0.2 && peak <= 1.0001, `${name}: peak ${peak.toFixed(2)}`);
  check(Math.abs(sum / x.length) < 0.003, `${name}: offset ${(sum / x.length).toFixed(4)}`);
  check(Math.abs(x[x.length - 1]) < 0.01, `${name}: ends with a click`);
  check(row.start <= start, `${name}: starts after ${row.start.toFixed(1)} ms`);
  check(row.end >= ms[0] && row.end <= ms[1], `${name}: ${row.end.toFixed(0)} ms long, expected ${ms.join('-')}`);
  check(row.share > 0.5, `${name}: only ${(row.share * 100).toFixed(0)} % between ${within.join(' and ')} Hz`);
  console.log(`${name.padEnd(22)} ${row.start.toFixed(1).padStart(5)} ms ${row.end.toFixed(0).padStart(6)} ms ${row.centroid.toFixed(0).padStart(6)} Hz ${(row.share * 100).toFixed(0).padStart(4)} %`);
  return { ...row, x };
}

const POWERS = { soft: 0.15, medium: 0.5, hard: 0.9 };
function family(name, render, spec, brighter = true) {
  const rows = Object.entries(POWERS).map(([label, p]) => sound(`${name}-${label}`, [render(p, 1)], SR, spec));
  if (brighter && rows.every(Boolean)) check(rows[2].centroid > rows[0].centroid, `${name}: a harder one is not brighter`);
  const again = render(0.5, 1);
  const other = render(0.5, 2);
  const same = rows[1].x;
  check(again.every((v, i) => v === same[i]), `${name}: the same seed gives another sound`);
  check(other.some((v, i) => Math.abs(v - same[i]) > 0.05), `${name}: variants are alike`);
}

console.log('sound                  starts   90% by  centre  in band');
for (const type of synth.SHOT_TYPES) {
  family(`hit-${type}`, (p, seed) => synth.renderHit(type, p, { sr: SR, seed }), { ms: [3, 60], within: [300, 9000] });
}
// the hit as the game plays it: crack first, then a ring that can be heard
const mp3 = fileURLToPath(new URL('../src/sound/tennis-racket1.mp3', import.meta.url));
const raw = spawnSync('ffmpeg', ['-v', 'error', '-i', mp3, '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1e8 });
const recording = raw.status === 0 && raw.stdout.length
  ? new Float32Array(raw.stdout.buffer.slice(raw.stdout.byteOffset, raw.stdout.byteOffset + (raw.stdout.length & ~3)))
  : null;
if (!recording) console.log('(no ffmpeg: the hits are not checked with the recording)');
const rms = (x, a, b) => {
  let e = 0;
  const from = Math.round(a * SR); const to = Math.min(x.length, Math.round(b * SR));
  for (let i = from; i < to; i++) e += x[i] * x[i];
  return Math.sqrt(e / (to - from));
};
const dB = (r) => 20 * Math.log10(r);
for (const [type, least] of [['flat', -21], ['serve', -21], ['topspin', -26], ['slice', -29]]) {
  const x = synth.renderHit(type, 0.9, { sr: SR, recording });
  if (wavDir) wav(`heard-${type}`, [x], SR);
  const ringing = dB(rms(x, 0.06, 0.09) / rms(x, 0, 0.01));
  console.log(`  ${type}: ring at 60-90 ms ${ringing.toFixed(1)} dB`);
  check(ringing > least, `hit-${type}: rings only ${ringing.toFixed(1)} dB, expected over ${least}`);
}
sound('hit-mishit', [synth.renderHit('flat', 0.5, { sr: SR, mishit: true })], SR, { ms: [5, 70], within: [300, 6000] });
for (const s of ['hard', 'clay', 'grass']) {
  family(`bounce-${s}`, (p, seed) => synth.renderBounce(s, p, { sr: SR, seed }), { ms: [2, 40], within: [120, s === 'hard' ? 7000 : 3000] });
  family(`step-${s}`, (p, seed) => synth.renderStep(s, p, { sr: SR, seed }), { ms: [8, 120], within: [60, 4500] }, false); // a slow step scuffs
  sound(`landing-${s}`, [synth.renderLanding(s, 0.6, { sr: SR })], SR, { ms: [30, 160], within: [60, 4000], start: 50 });
}
family('wall', (p, seed) => synth.renderWall(p, { sr: SR, seed }), { ms: [25, 160], within: [60, 1500], start: 14 });
{
  // loudness against speed: gain x energy, in full and as a small speaker gives it
  const small = (x) => { // two first-order high-passes at 350 Hz, a phone speaker
    const k = Math.exp((-2 * Math.PI * 350) / SR);
    let y = x;
    for (let n = 0; n < 2; n++) {
      const o = new Float32Array(y.length);
      let last = 0; let v = 0;
      for (let i = 0; i < y.length; i++) { v = k * (v + y[i] - last); last = y[i]; o[i] = v; }
      y = o;
    }
    return y;
  };
  const peak = (x) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const speeds = [2, 4, 6, 9.2, 9.3, 12, 16, 19.5, 19.7, 23, 28];
  const rows = speeds.map((v) => {
    const p = Math.min(1, v / 28);
    const level = [0.15, 0.5, 0.9][p < 0.33 ? 0 : p < 0.7 ? 1 : 2]; // as in src/audio.js
    const loud = [1, 2, 3].map((seed) => {
      const x = synth.renderWall(level, { sr: SR, seed });
      const s = small(x);
      check(dB(peak(s) / peak(x)) > -9, `wall at ${v} m/s: ${dB(peak(s) / peak(x)).toFixed(1)} dB left on a small speaker`);
      return [rms(x, 0, 0.1), rms(s, 0, 0.1)].map((r) => dB(r * synth.wallGain(v)));
    });
    return [0, 1].map((k) => [Math.min(...loud.map((l) => l[k])), Math.max(...loud.map((l) => l[k]))]);
  });
  speeds.forEach((v, i) => {
    console.log(`  wall ${String(v).padStart(4)} m/s: ${rows[i][0].map((d) => d.toFixed(1)).join('..')} dB, small speaker ${rows[i][1].map((d) => d.toFixed(1)).join('..')} dB`);
    if (i && v - speeds[i - 1] > 1) {
      check(rows[i][0][0] > rows[i - 1][0][1], `wall: not louder at ${v} than at ${speeds[i - 1]} m/s`);
      check(rows[i][1][0] > rows[i - 1][1][1], `wall: not louder at ${v} than at ${speeds[i - 1]} m/s on a small speaker`);
    }
  });
}
sound('net-tape', [synth.renderNet(true, 0.6, { sr: SR })], SR, { ms: [3, 150], within: [120, 6000] });
sound('net-body', [synth.renderNet(false, 0.6, { sr: SR })], SR, { ms: [15, 250], within: [80, 4000] });
sound('squeak', [synth.renderSqueak({ sr: SR })], SR, { ms: [30, 170], within: [700, 7000] });
sound('slide', [synth.renderSlide({ sr: SR })], SR, { ms: [80, 400], within: [400, 8000], start: 80 });
for (const seed of [1, 2]) sound('fall', [synth.renderFall({ sr: SR, seed })], SR, { ms: [40, 260], within: [50, 1200], start: 14 });
sound('toss', [synth.renderToss({ sr: SR })], SR, { ms: [20, 120], within: [500, 6000], start: 40 });
sound('grunt', [synth.renderGrunt(0.7, { sr: SR })], SR, { ms: [60, 350], within: [120, 3000], start: 40 });
sound('applause', drain(synth.renderApplause(1, { sr: 32000 })), 32000, { ms: [1200, 3400], within: [500, 6000], start: 900 });
for (const kind of ['groan', 'cheer', 'ooh']) {
  sound(`crowd-${kind}`, drain(synth.renderCrowdVoices(kind, { sr: 22050 })), 22050, { ms: [400, 1700], within: [100, 3000], start: 500 });
}
const murmur = drain(synth.renderMurmur({ sr: 22050, sec: 3 }));
if (wavDir) wav('murmur', murmur, 22050);
{
  // it loops: the step over the seam is no bigger than the steps around it
  const x = murmur[0];
  let step = 0;
  for (let i = 1; i < x.length; i++) step = Math.max(step, Math.abs(x[i] - x[i - 1]));
  check(Math.abs(x[0] - x[x.length - 1]) <= step, 'murmur: a click where it loops');
}

// --- what the two ears hear of a place (src/sound/space.js) ----------------------
{
  const file = readFileSync(new URL('../src/sound/kemar.bin', import.meta.url));
  const ears = space.createEars(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
  const band = (x, lo, hi, sr = SR) => { // mean level, dB
    let e = 0; let n = 0;
    for (let f = lo; f < hi; f += 60, n++) {
      const w = (2 * Math.PI * f) / sr;
      let re = 0; let im = 0;
      for (let i = 0; i < x.length; i++) { re += x[i] * Math.cos(w * i); im += x[i] * Math.sin(w * i); }
      e += re * re + im * im;
    }
    return 10 * Math.log10(e / n);
  };
  const onset = (x) => { const top = Math.max(...x.map(Math.abs)); return x.findIndex((v) => Math.abs(v) > top * 0.2); };
  console.log('\nfrom      left ear later   left - right   1.5-3 k   3-5 k   8-15 k');
  const heard = new Map();
  for (const az of [0, 30, 60, 90, 120, 150, 180, -90]) {
    const [l, r] = ears.at(az, 0, SR);
    const later = ((onset(l) - onset(r)) / SR) * 1e6;
    const louder = band(l, 1500, 8000) - band(r, 1500, 8000);
    const at = [[1500, 3000], [3000, 5000], [8000, 15000]].map(([lo, hi]) => band(r, lo, hi));
    heard.set(az, { later, louder, at });
    console.log(`${String(az).padStart(4)} deg ${later.toFixed(0).padStart(11)} us ${louder.toFixed(1).padStart(11)} dB   ${at.map((v) => v.toFixed(1).padStart(6)).join('  ')}`);
    check([...l, ...r].every(Number.isFinite), `ears at ${az}: not finite`);
    if (az > 0 && az < 180) check(later > 150 && later < 750 && louder < -4, `ears at ${az}: not heard on the right`);
  }
  for (const az of [0, 180]) check(heard.get(az).later === 0 && Math.abs(heard.get(az).louder) < 0.1, `ears at ${az}: not in the middle`);
  check(Math.abs(heard.get(90).later + heard.get(-90).later) < 30, 'ears: left is not the mirror of right');
  for (const [front, back] of [[0, 180], [30, 150], [60, 120]]) {
    const differ = heard.get(front).at[1] - heard.get(back).at[1];
    check(differ > 4, `ears: ${front} and ${back} degrees differ by only ${differ.toFixed(1)} dB at 3-5 kHz`);
  }
  for (const sr of [16000, 22050, 44100, 48000, 96000]) { // the same in every browser
    const [, r] = ears.at(30, 0, sr);
    check(Math.abs(band(r, 500, 6000, sr) - band(ears.at(30, 0, SR)[1], 500, 6000)) < 0.4, `ears: another level at ${sr} Hz`);
  }

  const ear = { x: 0, y: space.EARS, z: 12, yaw: 0 };
  const from = (...p) => space.bearing(ear, ...p);
  const near = (a, b, by = 1) => Math.abs(a - b) <= by;
  check(near(from(5, 1.6, 12).az, 90), 'bearing: the right side');
  check(near(from(-5, 1.6, 12).az, -90), 'bearing: the left side');
  check(near(from(0, 0, -12).az, 0), 'bearing: ahead');
  check(near(Math.abs(from(0, 0, 17).az), 180), 'bearing: behind');
  check(Math.abs(from(0.15, 0, 12).az) < 10, 'bearing: the own foot is under the head, not beside it');
  check(near(space.bearing({ ...ear, yaw: Math.PI / 2 }, 5, 1.6, 12).az, 0), 'bearing: a turned head');
  check(space.nearness(1) > 2.5 * space.nearness(24), 'nearness: the far end is hardly softer');
  // a hit at the far baseline: the wall behind it answers from ahead, at once
  const back = space.reflections(ear, 0, 1, -12);
  check(back.length === 4 && back.some((r) => near(r.az, 0) && near(r.later * SOUND_M_S, 13.4, 0.2)), 'reflections: the far wall');
  check(space.reflections({ ...ear, z: 21 }, 0, 1, 0).length === 0, 'reflections: heard from outside the walls');
  check(space.reflections(ear, 0, 1, 18.7).length === 3, 'reflections: a wall does not answer itself');
  const [near4, far4] = [space.bearing(ear, 4, 1, 8).az, space.bearing(ear, 4, 1, -12).az];
  check(near4 > far4 + 20, 'bearing: a place to the side is further round when it is close');
  check(drain(synth.renderApplause(0.3, { sr: 22050 })).length === space.BLOCKS.length, 'crowd: one channel per block');
}

if (problems.length) {
  console.error(`\n${problems.length} problem(s):`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log('\nok');
