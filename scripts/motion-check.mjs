#!/usr/bin/env node
// Headless check of the character animator (no Three.js, no browser):
//
//   node scripts/motion-check.mjs        (npm run motion:check)
//
// Drives every stroke, the serve and the run cycle the way the logic does and
// verifies that
//   - the strings are on the ball at the moment the logic hits it,
//   - planted feet do not slide and standing feet stay on the court,
//   - limbs keep their lengths and joints stay inside human limits,
//   - a running body goes up and down as one does, without a jerk.
import { deriveBodyMetrics } from '../src/entities/player/metrics.js';
import { createAnimator } from '../src/entities/player/animator.js';
import { CHARACTERS, reachRadius, serveContactHeight } from '../src/characters.js';

const DT = 1 / 60;
const G = 9.81;
const deg = (r) => (r * 180) / Math.PI;
const sub = (a, b) => a.map((v, i) => v - b[i]);
const len = (a) => Math.hypot(...a);
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, a.reduce((s, v, i) => s + v * b[i], 0) / (len(a) * len(b)))));

const problems = [];
const rows = [];

function rig(character, side) {
  const { REA } = CHARACTERS[character].stats;
  const reach = reachRadius(REA);
  const contactH = serveContactHeight(REA);
  const metrics = deriveBodyMetrics(reach, contactH);
  return { metrics, side, contactH, a: createAnimator({ metrics, side, reach, serveContactHeight: contactH }) };
}

/** Runs one scenario; positions are in player space and mirrored for the CPU. */
function run(label, r, { from, to, hitAt = null, root = () => [0, 0], ball = () => null, event = () => {}, standing = false, dive = false }) {
  const { a, metrics: m, side } = r;
  const f = side === 0 ? 1 : -1;
  const worst = { under: 0, contact: 0, slide: 0, float: 0, sink: 0, limb: 0, knee: 180, elbow: 180, wrist: 0 };
  let prev = null;
  let hitDone = hitAt === null;
  for (let t = from; t < to; t += DT) {
    const [x, z] = root(t);
    const b = ball(t);
    event(t, a);
    a.update(DT, x * f, z * f, b && { x: (b[0] + x) * f, y: b[1], z: (b[2] + z) * f });
    const { legs, arms, sweet } = a.state.ik;
    for (const n of Object.keys(a.bones)) {
      const { p, q } = a.bones[n];
      if (![...p, ...q].every(Number.isFinite)) { problems.push(`${label}: ${n} is not finite`); return; }
    }
    if (!hitDone && t >= hitAt - 1e-6) {
      hitDone = true;
      // frames rarely fall exactly on the hit: use the flight of the last frame
      worst.contact = Math.min(...[0, 0.2, 0.4, 0.6, 0.8, 1].map((u) => len(sub(sweet, ball(hitAt - u * DT)))));
    }
    const now = {};
    for (const n of ['R', 'L']) {
      const foot = a.state.feet[n];
      const toe = a.bones[`toe${n}`].p;
      const planted = !foot.air && !foot.step && legs[n].lift < 0.004;
      now[n] = planted ? [toe[0] + x, toe[2] + z] : null;
      if (prev?.[n] && now[n]) worst.slide = Math.max(worst.slide, len(sub(now[n], prev[n])) / DT);
      if (standing && !foot.step && !foot.air) worst.float = Math.max(worst.float, legs[n].lift);
      worst.sink = Math.max(worst.sink, -toe[1]);
      // knees, elbows and hands of a player on the ground stay above it
      if (dive) for (const [y, thick] of [[legs[n].K[1], 0.05], [arms[n].E[1], 0.035], [arms[n].target[1], 0.03]]) worst.under = Math.max(worst.under, thick - y);
      const { H, K, A } = legs[n];
      worst.limb = Math.max(worst.limb, Math.abs(len(sub(H, K)) - m.thighLen), Math.abs(len(sub(K, A)) - m.shinLen));
      worst.knee = Math.min(worst.knee, deg(angle(sub(H, K), sub(A, K))));
      const { S, E, W, target } = arms[n];
      worst.limb = Math.max(worst.limb, Math.abs(len(sub(S, E)) - m.upperArmLen), Math.abs(len(sub(E, W)) - m.wristLen));
      worst.elbow = Math.min(worst.elbow, deg(angle(sub(S, E), sub(W, E))));
      worst.wrist = Math.max(worst.wrist, deg(angle(sub(W, E), sub(target, W))));
    }
    prev = now;
  }
  rows.push([label, worst]);
  const check = (ok, text) => { if (!ok) problems.push(`${label}: ${text}`); };
  check(worst.contact < 0.06, `strings ${(worst.contact * 100).toFixed(1)} cm from the ball at the hit`);
  check(worst.slide < 0.75, `planted foot slides at ${worst.slide.toFixed(2)} m/s`);
  check(worst.float < 0.02, `standing foot ${(worst.float * 100).toFixed(1)} cm off the court`);
  check(worst.sink < 0.005, `toe ${(worst.sink * 100).toFixed(1)} cm below the court`);
  check(worst.under < 0.03, `knee, elbow or hand ${(worst.under * 100).toFixed(1)} cm in the court`);
  check(worst.limb < 0.004, `limb stretched by ${(worst.limb * 1000).toFixed(1)} mm`);
  check(worst.knee > 35, `knee folded to ${worst.knee.toFixed(0)} deg`);
  check(worst.elbow > 25, `elbow folded to ${worst.elbow.toFixed(0)} deg`);
  check(worst.wrist < 85, `wrist bent by ${worst.wrist.toFixed(0)} deg`);
}

// ball arriving at `c` at time tc with velocity (0, vy, vz), then hit back
const flight = (c, tc, vz = 15, vy = -1) => (t) => {
  const s = t - tc;
  return s <= 0
    ? [c[0], Math.max(0.05, c[1] + vy * s - 0.5 * G * s * s), c[2] + vz * s]
    : [c[0] - 2 * s, c[1] + 5 * s - 0.5 * G * s * s, c[2] - 24 * s];
};

const spots = {
  ideal: [0.62, 0.85, -0.2], jammed: [0.3, 1.0, -0.3], wide: [1.5, 0.8, -0.2], low: [0.8, 0.35, -0.3], high: [0.6, 1.55, -0.25], early: [0.7, 0.95, -0.9],
};
for (let c = 0; c < CHARACTERS.length; c++) {
  const who = CHARACTERS[c].name;
  // side 1 (CPU) hits at the nominal 0.18 s, side 0 (human) as early as 0.09 s
  for (const [side, tc] of [[1, 0.18], [0, 0.0917]]) {
    for (const type of ['topspin', 'flat', 'slice', 'drop', 'lob']) {
      for (const fh of [true, false]) {
        for (const [spot, at] of Object.entries(spots)) {
          const p = [fh ? at[0] : -at[0], at[1], at[2]];
          const r = rig(c, side);
          let fired = false;
          run(`${who} ${side ? 'cpu' : 'you'} ${fh ? 'fh' : 'bh'} ${type} ${spot}`, r, {
            from: -1, to: 1.4, hitAt: tc, ball: flight(p, tc), standing: spot !== 'high', // jumps to a high ball
            event: (t, a) => { if (!fired && t >= 0) { fired = true; a.startSwing(type, fh, ''); } },
          });
        }
      }
    }
    for (const [name, fh, p, vz, vy] of [
      ['volley fh', true, [0.6, 1.1, -0.45], 15, -1], ['volley fh low', true, [0.7, 0.5, -0.5], 15, -2],
      ['volley bh', false, [-0.6, 1.1, -0.45], 15, -1], ['volley bh wide', false, [-1.3, 1.0, -0.4], 15, -1],
      ['smash', true, [0.2, 2.4, -0.3], 7, -5], ['smash short', true, [0.3, 1.8, -0.5], 7, -5],
    ]) {
      const r = rig(c, side);
      let fired = false;
      run(`${who} ${side ? 'cpu' : 'you'} ${name}`, r, {
        from: -1, to: 1.4, hitAt: tc, ball: flight(p, tc, vz, vy),
        event: (t, a) => { if (!fired && t >= 0) { fired = true; a.startSwing('flat', fh, name.split(' ')[0]); } },
      });
    }
  }
  // serve: struck at the ideal height, and late by a human
  // `promised` is the serve the toss went up for, when the player hits another
  const serves = ['flat', 'topspin', 'slice'];
  for (const [name, late, kind, promised] of [
    ...serves.flatMap((s) => [[`serve ${s}`, 0, s, s], [`serve ${s} late`, 0.1, s, s]]),
    ...serves.flatMap((s) => serves.filter((o) => o !== s).map((o) => [`serve ${o} to ${s}`, 0.05, s, o])),
  ]) {
    const r = rig(c, late ? 0 : 1);
    const tc = r.a.serveContactT + late;
    const v0 = Math.sqrt(2 * G * (r.contactH - 1.7 + 0.18));
    const y = (t) => 1.7 + v0 * t - 0.5 * G * t * t;
    let step = 0;
    run(`${who} ${name}`, r, {
      from: -1, to: 2.4, hitAt: tc,
      ball: (t) => (t < 0 ? null : t <= tc ? [0.15, y(t), -0.3] : [0.15, y(tc) - 4 * (t - tc), -0.3 - 45 * (t - tc)]),
      event: (t, a) => {
        if (step === 0) { step = 1; a.update(DT, 0, 0, null); a.awaitServe(); }
        if (step === 1 && t >= 0) { step = 2; a.startServe(promised); }
        if (step === 2 && t >= tc) { step = 3; a.serveAs(kind); }
      },
    });
  }
  // running, stopping and changing direction
  for (const [name, vx, vz] of [['run forward', 0, -6], ['run right', 6, 0], ['run left', -6, 0], ['run back', 0, 5], ['run diagonal', 4.2, -4.2]]) {
    const path = (t) => {
      const s = Math.min(t, 1.2) - Math.max(0, Math.min(t - 1.6, 0.8));
      return [vx * Math.max(0, s), vz * Math.max(0, s)];
    };
    run(`${who} ${name}`, rig(c, 0), { from: -0.5, to: 3, root: path });
  }
  // a steady run: lowest over the foot that carries, highest with both feet off the court
  for (const [speed, low, high] of [[8, 0.2, 0.28], [6, 0.18, 0.26], [4, 0.11, 0.18]]) {
    const { a } = rig(c, 0);
    const label = `${who} run at ${speed} m/s`;
    const body = [];
    for (let t = 0; t < 3; t += DT / 4) {
      a.update(DT / 4, speed * t, 0, null);
      const { R, L } = a.state.feet;
      if (t > 1.5) body.push({ y: a.bones.pelvis.p[1], off: R.air && L.air });
    }
    const top = body.reduce((p, q) => (q.y > p.y ? q : p));
    const bottom = body.reduce((p, q) => (q.y < p.y ? q : p));
    const way = top.y - bottom.y;
    const jerk = Math.max(...body.slice(1).map((q, i) => Math.abs(q.y - body[i].y)));
    if (way < low || way > high) problems.push(`${label}: the body moves ${(way * 100).toFixed(1)} cm up and down`);
    if (!top.off || bottom.off) problems.push(`${label}: highest over a foot or lowest in the air`);
    if (jerk > 0.014) problems.push(`${label}: the body jumps by ${(jerk * 100).toFixed(1)} cm`);
  }
}

// dives: every way within 110 degrees of the net, low and high balls, off a run or not
for (let c = 0; c < CHARACTERS.length; c++) {
  for (const side of [0, 1]) {
    for (let deg110 = -110; deg110 <= 110; deg110 += 22) {
      for (const [y, tc, len] of [[0.15, 0.2, 1.4], [0.5, 0.1333, 1.1], [0.7, 0.3, 2.6], [1.45, 0.38, 2.2]]) {
        const a0 = (deg110 * Math.PI) / 180;
        const way = [Math.sin(a0), -Math.cos(a0)];
        const at = [way[0] * (len + 1.8), y, way[1] * (len + 1.8)];
        const slide = (s) => (s < 0 ? 0 : 0.45 * (len / tc) * (Math.min(s, 0.25) - Math.min(s, 0.25) ** 2 / 0.5));
        const root = (t) => {
          const d = t < 0 ? 0 : (len / tc) * Math.min(t, tc) + slide(t - tc);
          return [way[0] * d, way[1] * d];
        };
        const f = side === 0 ? 1 : -1;
        const v = [-3 * way[1], 0, 14];
        let fired = false;
        run(`${CHARACTERS[c].name} ${side ? 'cpu' : 'you'} dive`, rig(c, side), {
          from: -0.5, to: tc + 2, hitAt: tc, root, dive: true,
          // relative to the player, as `run` wants it
          ball: (t) => {
            const [x, z] = root(t);
            const s = t - tc;
            const [vx, vz] = s <= 0 ? [v[0], v[2]] : [0, -12];
            return [at[0] + vx * s - x, Math.max(0.04, y - (s <= 0 ? 0 : -3 * s + 4.9 * s * s)), at[2] + vz * s - z];
          },
          event: (t, a) => { if (!fired && t >= 0) { fired = true; a.startDive(way, at, tc); } },
        });
      }
    }
  }
}

// between points: glad, very glad or beaten, also when asked in the middle of a stroke
for (const kind of ['point', 'big', 'down']) {
  for (const [name, at] of [['', 0], [' after a stroke', 0.25]]) {
    const r = rig(4, 0);
    let fired = 0;
    let shown = 0;
    const [left, right] = [[9, -9], [9, -9]]; // lowest and highest place of each hand
    run(`Ace ${kind}${name}`, r, {
      from: -0.5, to: 3, ball: flight(spots.ideal, 0.0917),
      event: (t, a) => {
        if (fired === 0 && t >= 0) { fired = 1; if (at) a.startSwing('flat', true, ''); }
        if (fired === 1 && t >= at) { fired = 2; a.celebrateNow(kind); }
        const c = a.state.celebrate;
        if (c) shown = Math.max(shown, c.t);
        if (c && c.t > 0.3 && c.t < 1.3) {
          for (const [hand, sd] of [[left, 'L'], [right, 'R']]) {
            const y = a.state.ik.arms[sd].target[1];
            hand[0] = Math.min(hand[0], y); hand[1] = Math.max(hand[1], y);
          }
        }
      },
    });
    if (shown < 1.5) problems.push(`Ace ${kind}${name}: not shown`);
    // the right fist pumps, the left arm hangs
    if (kind !== 'down' && right[1] - right[0] < 0.12) problems.push(`Ace ${kind}${name}: the fist hardly moves`);
    if (left[1] > 1 || left[1] - left[0] > 0.1) problems.push(`Ace ${kind}${name}: the left hand is at ${left.map((v) => v.toFixed(2)).join('-')} m`);
  }
}

const groups = new Map();
for (const [label, w] of rows) {
  const key = label.replace(/^\S+ (cpu |you )?/, '').replace(/ (ideal|jammed|wide|low|high|early)$/, '');
  const g = groups.get(key) || { n: 0, contact: 0, slide: 0, knee: 180, elbow: 180, wrist: 0 };
  g.n++;
  for (const k of ['contact', 'slide', 'wrist']) g[k] = Math.max(g[k], w[k]);
  for (const k of ['knee', 'elbow']) g[k] = Math.min(g[k], w[k]);
  groups.set(key, g);
}
console.log('motion           runs  worst: contact  foot slide  knee  elbow  wrist');
for (const [key, g] of groups) {
  console.log(`${key.padEnd(16)} ${String(g.n).padStart(4)}  ${(g.contact * 100).toFixed(1).padStart(11)} cm ${g.slide.toFixed(2).padStart(7)} m/s ${g.knee.toFixed(0).padStart(5)} ${g.elbow.toFixed(0).padStart(6)} ${g.wrist.toFixed(0).padStart(6)}`);
}
if (problems.length) {
  console.error(`\n${problems.length} problem(s):`);
  for (const p of problems.slice(0, 40)) console.error(`  ${p}`);
  process.exit(1);
}
console.log(`\nok: ${rows.length} scenarios`);
