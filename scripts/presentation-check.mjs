// Checks of what surrounds the game and needs no browser: the replay recorder,
// the gamepad, the remembered setup, the dive cue and the evenness of motion at any
// refresh rate.
//   npm run logic:build && npm run presentation:check
import { createReplayBuffer } from '../src/replay-buffer.js';
import { createGamepad, stick } from '../src/gamepad.js';
import { makeHost } from './autotune/host-mock.mjs';

let failed = 0;
let run = 0;
function check(ok, what) {
  run++;
  if (!ok) { failed++; console.error(`FAIL ${what}`); }
}

// --- replay: rows come back where they were, evenly, with unit quaternions ------
{
  const N = 3;
  const bones = (t) => Array.from({ length: N }, (_, i) => ({
    p: [t + i, 2 * t, 0], q: [0, Math.sin(t / 2), 0, Math.cos(t / 2)], s: 1,
  }));
  for (const hz of [50, 60, 90, 144]) {
    const r = createReplayBuffer(N, 120);
    for (let i = 1; i <= hz * 1.9; i++) {
      const t = i / hz;
      const ball = { active: true, pos: { x: t * 10, y: 1, z: -t * 10 }, spin: { x: 1, y: 2, z: 3 } };
      r.record(ball, { pos: { x: t, z: 5 }, bones: bones(t) }, { pos: { x: -t, z: -5 }, bones: bones(-t) }, 1 / hz);
      if (i === Math.round(hz * 1.5)) r.heard('sfxHit', [1]);
    }
    const clip = r.snapshot(90);
    check(clip.frames === 90, `${hz} Hz: clip length`);
    let last = null;
    for (let k = 0; k < 89; k += 0.5) {
      const row = clip.at(k);
      if (last !== null) check(Math.abs(row[1] - last - 10 / 120) < 1e-3, `${hz} Hz: half speed is even`);
      last = row[1];
      check(Math.abs(Math.hypot(...row.slice(15, 19)) - 1) < 1e-5, `${hz} Hz: unit quaternion`);
      check(Math.abs(Math.atan2(row[16], row[18]) * 2 - row[7]) < 2e-3, `${hz} Hz: pose goes with the place`);
    }
    check(clip.sounds.length === 1 && Math.abs(clip.sounds[0].at - 66) < 3, `${hz} Hz: sound in its place`);
  }
  const r = createReplayBuffer(N, 200);
  for (let i = 0; i < 120; i++) {
    const x = i < 60 ? 0 : 5;
    r.record({ active: true, pos: { x, y: 1, z: 0 } }, { pos: { x, z: 5 }, bones: bones(0) }, { pos: { x: 0, z: -5 }, bones: bones(0) }, 1 / 60);
  }
  const clip = r.snapshot(120);
  for (let k = 0; k < 119; k += 0.25) check([0, 5].includes(clip.at(k)[1]), 'a cut is not blended');
}

// --- gamepad --------------------------------------------------------------------
{
  globalThis.window ??= { addEventListener() {} };
  const pad = {
    index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
  };
  let pads = [pad];
  let screen = '';
  let codes = '';
  let move = null;
  const calls = [];
  const g = createGamepad({
    input: { setPad(c, m) { codes = [...c].join(); move = m; } },
    screen: () => screen,
    onUse() {}, onQuit() { calls.push('quit'); }, onIntro() { calls.push('intro'); }, onLost() { calls.push('lost'); },
    pads: () => pads,
  });
  let t = 0;
  const step = (held, axes = [0, 0]) => {
    pad.buttons.forEach((b, i) => { b.pressed = held.includes(i); });
    pad.axes = [...axes, 0, 0];
    g.poll(t += 16);
  };
  const same = (a, b, what) => check(JSON.stringify(a) === JSON.stringify(b), `pad: ${what} (${JSON.stringify(a)})`);
  step([0]); same(codes, 'KeyZ', 'A is flat');
  step([0, 1]); same(codes, 'KeyZ,KeyX', 'two buttons');
  step([], [0.08, 0.1]); same(move, { x: 0, z: 0 }, 'drift does not move');
  step([], [0, -1]); same(move, { x: 0, z: -1 }, 'pushed all the way');
  check(Math.abs(Math.hypot(...Object.values(stick(0.7, 0.7))) - 1) < 1e-9, 'pad: a diagonal is no faster');
  step([9]); same(codes, 'Escape', 'Start pauses');
  screen = 'pause';
  step([9]); same(codes, '', 'a button held since play does nothing in the menu');
  step([]); step([9]); same(codes, 'Escape', 'Start goes on');
  step([2]); step([2]); step([]); step([2]); same(calls, ['quit', 'quit'], 'each press of X counts once');
  screen = '';
  step([2]); same(codes, '', 'held into the match: no stroke');
  screen = 'results';
  step([]); step([0]); same(codes, '', 'the results wait a moment');
  for (let i = 0; i < 60; i++) step([0]);
  same(codes, '', 'and want a fresh press');
  step([]); step([0]); same(codes, 'Enter', 'then A leaves them');
  screen = 'setup';
  step([]); step([], [0, 1]); same([codes, move], ['ArrowDown', { x: 0, z: 0 }], 'the stick chooses in a menu');
  pads = [];
  step([]); step([]); same(calls.slice(2), ['lost'], 'unplugged: told once');
}

// --- the picture moves evenly though the game steps 240 times a second ----------
{
  const logic = await import('../_build/js/release/build/logic/game/game.js');
  const uneven = (hz, blend) => { // worst change of the ball's speed from frame to frame, share of it
    const host = makeHost({});
    let ball = null;
    host.render = new Proxy({}, {
      get: (_, k) => (k === 'setBall' ? (a, x, y, z) => { ball = a ? [x, y, z] : null; } : () => 0),
    });
    logic.init(host, 5);
    logic.resetParams();
    logic.setCpuMode(1);
    logic.setMatchPolicy(0, 0, 0, 0);
    logic.menuCmd('play', 0, 0); logic.menuCmd('go', 0, 0);
    let acc = 0;
    let was = null;
    let v = 0;
    let sum = 0;
    let n = 0;
    for (let i = 0; i < hz * 40; i++) {
      acc += 1 / hz;
      while (acc >= 1 / 240) { logic.fixedUpdate(1 / 240); acc -= 1 / 240; }
      logic.setBlend(blend ? acc * 240 : 1);
      logic.frameUpdate(1 / hz);
      const now = ball && was ? Math.hypot(ball[0] - was[0], ball[1] - was[1], ball[2] - was[2]) * hz : 0;
      if (now > 12 && v > 12) { sum += Math.min(1, Math.abs(now - v) / v); n++; }
      was = ball; v = now;
    }
    return n > 100 ? sum / n : NaN;
  };
  for (const hz of [60, 75, 90, 120, 144]) {
    const [without, withBlend] = [uneven(hz, false), uneven(hz, true)];
    console.log(`${hz} Hz: the ball's speed changes by ${(100 * without).toFixed(1)} % from frame to frame, ${(100 * withBlend).toFixed(1)} % as drawn`);
    check(withBlend < 0.03, `even motion at ${hz} Hz`);
  }
}

// --- the setup of the last match comes back, and nonsense does not ----------------
{
  const logic = await import('../_build/js/release/build/logic/game/game.js');
  const started = (stored) => {
    const host = makeHost({});
    let kept = null;
    host.loadSetup = () => stored;
    host.saveSetup = (v) => { kept = v; };
    logic.init(host, 5);
    logic.menuCmd('play', 0, 0); logic.menuCmd('go', 0, 0);
    return kept;
  };
  const usual = started('');
  check(started('2,0,1') === '2,0,1', 'the last setup is kept');
  check(usual !== '2,0,1' && /^\d,\d,\d$/.test(usual), 'a first match has the usual setup');
  for (const junk of ['9,0,1', '2,0', 'abc', '2,0,1,1', '-1,0,1']) check(started(junk) === usual, `"${junk}" is ignored`);
}

// --- diving is within a person's reach ---------------------------------------------
// The ring stays long enough to react to it, a tap at any moment of it is a dive, and so
// is a tap in the last half second for a ball that is well outside the circle.
{
  const logic = await import('../_build/js/release/build/logic/game/game.js');
  const TAP = 5; // frames that a finger stays down
  // `react`: frames from the ring to the tap; null = never mind the ring, tap some time
  // before the ball is there
  const play = (react, seeds) => {
    const taps = []; // { dived, gone: out or bounced twice before that }
    const rings = []; // for the ones that were left alone: how long they showed (s)
    for (let seed = 1; seed <= seeds; seed++) {
      const host = makeHost({});
      let ball = null;
      let was = null;
      let me = [0, 12];
      let cue = 0;
      let cueAt = 0;
      let held = '';
      let press = 0;
      let mx = 0;
      let mine = null; // the tap for the ball in play
      let landed = false; // that ball has bounced
      let falling = false;
      let hits = 0;
      let tick = 0;
      let when = 0.3;
      host.render = new Proxy({}, {
        get: (_, k) => (k === 'setBall' ? (a, x, y, z) => { ball = a ? [x, y, z] : null; }
          : k === 'setPlayer' ? (side, x, z) => { if (side === 0) me = [x, z]; } : () => 0),
      });
      host.audio = new Proxy({}, { get: (_, k) => (k === 'sfxHit' ? () => { mine = null; landed = false; hits++; when = 0.2 + ((hits * 37) % 30) / 100; } : () => 0) });
      host.input = { ...host.input, moveX: () => mx, moveZ: () => 0, shotHeld: () => held, shotKey: () => (tick % 53 === 0 ? 'flat' : '') };
      host.diveCue = (level) => { if (level && !cue) cueAt = tick; if (!level && cue && !mine) rings.push((tick - cueAt) / 60); cue = level; };
      host.dive = (side) => { if (side === 0 && mine) mine.dived = true; };
      logic.init(host, 900 + seed);
      logic.resetParams();
      logic.setMatchPolicy(0, 0, 0, 1); // the CPU serves
      logic.menuCmd('play', 0, 0); logic.menuCmd('set', 3, 2); logic.menuCmd('go', 0, 0);
      for (let i = 0; i < 60 * 150; i++) {
        tick++;
        logic.handleInput();
        for (let k = 0; k < 4; k++) logic.fixedUpdate(1 / 240);
        logic.frameUpdate(1 / 60);
        const vz = ball && was ? (ball[2] - was[2]) * 60 : 0;
        const vx = ball && was ? (ball[0] - was[0]) * 60 : 0;
        mx = 0;
        if (!ball) { was = null; mine = null; hits = 0; held = ''; press = 0; continue; }
        if (press > 0 && --press === 0) held = '';
        const vy = was ? ball[1] - was[1] : 0;
        const bounced = falling && vy > 0 && ball[2] > 0 && ball[1] < 0.7;
        falling = vy < 0;
        if (!landed && bounced) {
          landed = true;
          // going out: rightly left alone
          if (mine && (Math.abs(ball[0]) > 4.1 || ball[2] > 11.8)) mine.gone = true;
        } else if (bounced && mine) mine.gone = true;
        was = ball;
        if (vz < 3 || press > 0) continue;
        const left = (me[1] - 0.3 - ball[2]) / vz;
        const off = ball[0] + vx * left - me[0];
        // a late start, and a moment's hesitation now and then, as people do
        if (left < 0.6 && left > 0 && tick % 23 > 2) mx = Math.sign(off);
        if (mine || !mx) continue;
        const far = Math.abs(off) - 2.3; // outside the circle
        const now = react === null ? hits > 1 && left < when && left > 0.15 && far > 0.9 && far < 1 + 2 * left
          : cue === 2 && tick - cueAt >= react;
        if (now) { mine = { dived: false, gone: false }; taps.push(mine); held = 'topspin'; press = TAP; } else if (!cue && left < 0.15) { held = 'topspin'; press = 1; }
      }
    }
    const fair = taps.filter((t) => t.dived || !t.gone);
    return { taps: fair.length, dives: fair.filter((t) => t.dived).length, rings };
  };
  const alone = play(1e9, 10).rings;
  const short = alone.filter((d) => d < 0.25).length;
  console.log(`${alone.length} rings left alone, ${short} of them too short to react to`);
  check(alone.length > 0 && short <= alone.length / 3, 'the ring stays long enough');
  for (const react of [0, 9, 15]) {
    const { taps, dives } = play(react, 10);
    console.log(`tap ${Math.round(react * 1000 / 60)} ms after the ring appears: ${dives} dives from ${taps} taps`);
    check(taps >= 3 && dives === taps, 'every tap while the ring shows is a dive');
  }
  const any = play(null, 6);
  console.log(`tap 0.2-0.5 s before a ball well outside the circle: ${any.dives} dives from ${any.taps} taps`);
  check(any.taps >= 20 && any.dives >= any.taps * 0.8, 'the moment of the tap does not matter');
}

if (failed) { console.error(`${failed} of ${run} failed`); process.exit(1); }
console.log(`ok: ${run} checks`);
