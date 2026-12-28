// Character animator: turns what the game logic reports (court position, swing
// and serve events, the ball) into the root-space transform of every bone.
//
// Layers, bottom to top:
//   1. locomotion - ready stance / run cycle, driven by the real displacement
//   2. a stroke or serve from motions.js, on a phase axis whose 1 is contact
//   3. ball matching - around contact the body and the racket are moved so the
//      strings meet the ball the logic is about to hit
//   4. feet - planted feet are locked to the court and only move by stepping
//   5. two-bone solvers for arms and legs, twist and helper bones, gaze
//
// Everything is cosmetic: nothing here is read back by the logic. Free of
// Three.js so it can be exercised headless (scripts/motion-check.mjs).
//
// All maths happens in "player space": +x to the player's right, -z to the net.
import {
  add, addScaled, clamp, cross, dist, dot, len, lerp, mix, norm, perp, qAxis, qBody, qFrameYZ, qFromTo,
  qInv, qMul, qRot, qSlerp, scale, smooth, sub,
} from './vec.js';
import { BONES, bindPose } from './body-model.js';
import { GRIP_ANGLE, RACKET } from './metrics.js';
import { DIVE_END, DIVE_THUD, divePose } from './dive.js';
import { CHANNELS, READY, SERVES, TOSS_RELEASE, strokeMotion } from './motions.js';

const G = 9.81;
const TAU = Math.PI * 2;

// Swing clock, mirroring logic/game/game.js.mbt.
const CONTACT_T = 0.18; // nominal contact
const WINDOW = 0.09; // the human's contact may come this much earlier or later
const FOLLOW_T = 0.42; // contact -> end of the follow-through
const RECOVER_T = 0.34; // follow-through -> ready
const PREPARE_T = 0.62; // racket preparation starts this long before the ball arrives
const PREPARE_RATE = 4.2; // fastest preparation, phase units per second

// Serve toss, mirroring start_toss in logic/game/game.js.mbt.
const TOSS_FROM = TOSS_RELEASE;
const RITUAL_CYCLE = 0.8; // s from one push of the ball to the next
const RITUAL_BOUNCES = 3;
const TOSS_OVER = 0.18; // the toss peaks this far above the contact height

const BOB = 4.5; // the fastest the body rises or falls on the run, so a sudden turn or start does not snap it (m/s)
const SINK = 1.8; // how fast a wide stance at the end of a run lowers the body (m/s)
const KNEE_R = 0.055; // half as thick as a knee (m)
const MAX_WRIST = 1.2; // the wrist bends at most ~69 degrees...
const MAX_RACKET_ANGLE = GRIP_ANGLE + 1.17; // ...then the racket follows the arm
const cos50 = Math.cos(GRIP_ANGLE);
const sin50 = Math.sin(GRIP_ANGLE);

function lerpPose(a, b, w) {
  const o = {};
  for (const ch of Object.keys(CHANNELS)) {
    o[ch] = CHANNELS[ch] === 1 ? lerp(a[ch], b[ch], w) : mix(a[ch], b[ch], w);
  }
  return o;
}
const follow = (tau, dt) => 1 - Math.exp(-dt / tau);
const wrap = (a) => a - TAU * Math.round(a / TAU);

export function createAnimator({ metrics: m, side, reach, serveContactHeight }) {
  const k = m.k;
  const flip = side === 0 ? 1 : -1; // world -> player space
  const bind = bindPose(m);
  const bones = {};
  for (const n of BONES) bones[n] = { p: bind[n].p.slice(), q: bind[n].q.slice(), s: 1 };

  // Toss flight time to the contact height on the way down.
  const tossV = Math.sqrt(2 * G * (serveContactHeight - TOSS_FROM + TOSS_OVER));
  const serveContactT = (tossV + Math.sqrt(2 * G * TOSS_OVER)) / G;

  // The human also gets a small grace distance, and more on returns of serve.
  // Overestimating only means the racket is in place early and waits.
  const humanReach = reach * 1.25 + 0.25;
  const humanReachH = 1.15 + reach + 0.2; // the logic's ordinary limit upwards

  const maxLeg = (m.thighLen + m.shinLen) * 0.992;
  const maxArm = (m.upperArmLen + m.wristLen) * 0.995;
  // closest the wrist gets to the shoulder: elbow folded to 34 degrees
  const folded = (l) => Math.sqrt(m.upperArmLen ** 2 + l ** 2 - 2 * m.upperArmLen * l * Math.cos(0.6));
  const minArm = folded(m.wristLen);
  const minReach = folded(m.forearmLen);

  const st = {
    root: [0, 0], // court position in player axes
    prev: null,
    vel: [0, 0],
    slow: [0, 0], // the speed of a moment ago
    run: 0, // 0 standing .. 1 running
    face: 0, // body yaw into the run
    phase: 0, // run cycle
    gait: { straight: 1 }, // see gait()
    stood: 1, // seconds since the last run
    bob: 0, // height of the bounce now, see bounce()
    lower: 0, // how far a wide stance pulls the body down
    time: 0,
    prep: { p: -1, fh: true, kind: '' },
    swing: null, // { motion, t, tc, p0, struck, ball }
    dive: null, // { t, tc, yaw, ball, feet: where they were, thud }
    serve: null, // { t, struck, ball, mo, was, blend }
    server: false, // has the ball and is about to serve
    ritual: 0, // s into bouncing the ball
    held: null, // where that ball is, in player axes on the court
    tapped: false, // it touched the court in this frame
    waiting: 0, // before the toss: seconds spent in the serve stance, 0 = no
    fade: null, // { from, t, d }
    pose: null,
    lunge: [0, 0, 0], // step towards the ball: target, and what is applied
    shift: [0, 0, 0],
    split: 0, celebrate: null, wish: null, slide: 0,
    lean: [0, 0], // how the body answers a change of speed: to the right, to the back
    gaze: [0, 0],
    ball: null, ballVel: null, hit: null, bounced: false, gazeHold: null,
    feet: null,
    touch: null, // per foot: { up, peak } since it last left the court
    flight: 0, landed: 1, // both feet off: how high; seconds since coming down
    thud: 0, // the body came down on the court in this frame, at so many m/s
    touchdowns: [], // this frame's feet arriving on the court (for the sound)
    grip: { R: null, L: null }, // last frame: where round the handle each hand sat
    elbow: { R: null, L: null }, // ...and where the elbows pointed
    maxSwivel: 0,
    ik: {},
  };

  // --------------------------------------------------------------- ball input

  function trackBall(ball, dt) {
    if (!ball || dt <= 0) { st.ball = null; st.ballVel = null; st.hit = null; st.bounced = false; return; }
    const b = [ball.x * flip, ball.y, ball.z * flip];
    if (st.ball) {
      const v = scale(sub(b, st.ball), 1 / dt);
      const was = st.ballVel;
      st.hit = null;
      if (was) {
        // A racket shows as a sudden loss of approach speed well above the
        // court; a bounce happens at court level and keeps most of it.
        const low = Math.min(b[1], st.ball[1]) + Math.min(0, was[1] * dt) < 0.12;
        const bounce = low && was[1] < 0 && v[2] * was[2] > 0;
        if (bounce) st.bounced = true;
        else if (was[2] > 0.3 && v[2] < was[2] * 0.75 - 0.2) {
          st.hit = addScaled(st.ball, was, dt * 0.5);
          st.bounced = false;
        } else if (v[2] * was[2] < 0) st.bounced = false;
      }
      st.ballVel = len(v) > 120 ? null : v; // a teleport, not a flight
    }
    st.ball = b;
  }

  /** Ball position in player space after `t` seconds of free flight. */
  function ballAfter(t) {
    if (!st.ballVel) return null;
    let y = st.ball[1] + st.ballVel[1] * t - 0.5 * G * t * t;
    if (y < 0.05) y = 0.05 + (0.05 - y) * 0.7;
    return [
      st.ball[0] + st.ballVel[0] * t - st.root[0] - st.vel[0] * t * 0.5,
      y,
      st.ball[2] + st.ballVel[2] * t - st.root[1] - st.vel[1] * t * 0.5,
    ];
  }
  const toLocal = (b) => [b[0] - st.root[0], b[1], b[2] - st.root[1]];
  const toCourt = (b) => [b[0] + st.root[0], b[1], b[2] + st.root[1]];
  const ballNow = () => (st.ball ? toLocal(st.ball) : null);
  const incoming = (v = 2) => !!st.ballVel && st.ballVel[2] > v;

  // ------------------------------------------------------------------ strokes

  function startFade(d) { if (st.pose) st.fade = { from: st.pose, t: 0, d }; }

  function startSwing(type, fh, motion) {
    st.dive = null;
    const mo = strokeMotion(type, fh, motion);
    const ready = st.prep.fh === fh ? st.prep.p : -1;
    // The human's contact is the first moment the ball is in reach inside the
    // timing window, or, for the longer reach of a slice or a smash, when it is
    // nearest; the CPU always hits at the nominal time.
    let tc = CONTACT_T;
    if (side === 0 && incoming(0.3)) {
      let near = 0.6;
      for (let t = CONTACT_T - WINDOW; t <= CONTACT_T + WINDOW; t += 0.01) {
        const b = ballAfter(t);
        if (!b) continue;
        const gap = Math.max(Math.hypot(b[0], b[2]) - humanReach, b[1] - humanReachH);
        if (gap < near) { near = gap; tc = t; }
        if (gap <= 0) break;
      }
    }
    startFade(0.07);
    st.lunge = st.shift;
    st.swing = { mo, t: 0, first: true, tc, p0: Math.max(-1, ready), struck: false, ball: null, fh };
    st.serve = null; st.waiting = 0; st.celebrate = null; st.wish = null;
    st.prep.p = -1; st.server = false;
  }

  function swingPhase(s) {
    const arrive = s.struck ? s.tc : s.tc - 0.012; // strings in place just before the hit
    if (s.t < s.tc) {
      const u = Math.min(1, s.t / arrive);
      return lerp(s.p0, 1, s.p0 < -0.3 ? u ** 1.15 : u ** 1.25);
    }
    const u = clamp((s.t - s.tc) / FOLLOW_T, 0, 1);
    return 2 - (1 - u) ** 2;
  }

  function updateSwing(dt) {
    const s = st.swing;
    // the logic fires the swing somewhere inside the first frame
    s.t += s.first ? dt / 2 : dt;
    s.first = false;
    if (!s.struck) {
      if (st.hit) {
        // the logic has hit the ball: lock on to where that happened
        s.struck = true;
        s.ball = st.hit;
        if (s.t < s.tc - 0.02) startFade(0.045);
        s.tc = s.t; // this frame is the hit
        st.gazeHold = { at: s.ball, t: 0.14 };
      } else {
        const b = incoming(0.3) ? ballAfter(Math.max(0, s.tc - s.t)) : null;
        // still coming at the planned moment: wait on the ball a little longer
        if (b && s.t > s.tc && s.t < CONTACT_T + WINDOW && b[2] < 0.4) s.tc = s.t;
        if (b && Math.hypot(b[0], b[2]) < reach * 1.5 && b[1] < 4.3) s.ball = toCourt(b);
      }
    }
    if (s.t > s.tc + FOLLOW_T + RECOVER_T) { st.swing = null; st.lunge = st.shift; }
  }

  /** Early racket preparation while the ball is on its way. */
  function updatePrep(dt) {
    let want = -1;
    const pr = st.prep;
    if (!st.swing && !st.serve && !st.waiting && incoming()) {
      const b = ballNow();
      const tt = (-0.25 - b[2]) / st.ballVel[2];
      if (tt > -0.02 && tt < PREPARE_T + 0.25) {
        const at = ballAfter(Math.max(0, tt));
        if (Math.abs(at[0]) < 4.2) {
          const fh = at[0] >= 0;
          if (fh !== pr.fh && (pr.p < -0.8 || Math.abs(at[0]) > 0.3)) {
            if (pr.p > -0.95) startFade(0.16);
            pr.fh = fh;
          }
          const nearNet = Math.abs(st.root[1]) < 8.5;
          const kind = nearNet && at[1] > 1.75 ? 'smash' : nearNet && !st.bounced && Math.abs(st.root[1]) < 7 ? 'volley' : '';
          if (kind !== pr.kind) {
            if (pr.p > -0.95) startFade(0.16);
            pr.kind = kind;
          }
          // coil, then let the racket start to drop as the ball gets here
          want = -1 + smooth(PREPARE_T, 0.2, tt) + 0.3 * smooth(0.32, 0.12, tt);
        }
      }
    }
    pr.p += clamp(want - pr.p, -PREPARE_RATE * 0.6 * dt, PREPARE_RATE * dt);
  }

  // --------------------------------------------------------------------- dive

  /** `way`: the unit vector of the flight; `ball`: where it is met; in player axes on the court. */
  function startDive(way, ball, tc) {
    startFade(0.09);
    st.dive = {
      t: 0, first: true, tc, ball, yaw: Math.atan2(-way[0], -way[1]), feet: { R: { ...st.feet.R }, L: { ...st.feet.L } }, down: false,
    };
    st.swing = null; st.serve = null; st.waiting = 0; st.celebrate = null; st.wish = null;
    st.prep.p = -1; st.split = 0; st.slide = 0;
    st.gazeHold = { at: ball, t: tc };
  }

  function endDive() {
    st.dive = null;
    startFade(0.12);
    for (const n of ['R', 'L']) st.feet[n] = { ...st.feet[n], lift: 0, pitch: 0, step: null, air: false };
    for (const n of ['R', 'L']) st.touch[n] = { up: false, peak: 0 };
    st.lunge = [0, 0, 0]; st.shift = [0, 0, 0];
  }

  /** The body of a diving player: nothing of the other layers applies. */
  function composeDive(dt) {
    const s = st.dive;
    s.t += s.first ? dt / 2 : dt; // taken off somewhere inside the first frame
    s.first = false;
    const after = s.t - s.tc;
    if (!s.down && after >= DIVE_THUD) { s.down = true; st.thud = 3; }
    const p = after < 0 ? s.t / s.tc : 1 + after;
    const a = divePose(p, s.ball[1]);
    // back to facing the net while getting up
    const yaw = s.yaw * (1 - smooth(0.45, DIVE_END - 0.1, after));
    const q = qAxis([0, 1, 0], yaw);
    const o = (v) => qRot(q, scale(v, k));
    let pose = {
      ...READY,
      pel: [0, a.h * k - m.hipJointY, 0], prot: [yaw, a.prot[1], 0], crot: a.crot,
      rh: o(a.rh), rd: qRot(q, a.rd), re: qRot(q, a.re), lh: o(a.lh), le: qRot(q, a.le),
      grip: 0, lr: 0,
    };
    // the strings look at the net as they meet the ball, and at the court afterwards
    const met = smooth(0.35, 0.9, p) * (1 - smooth(1.02, 1.12, p));
    pose.rn = norm(mix([-0.3, -0.9, -0.2], [0, 0.3, -1], met));
    // the racket arm goes for the ball
    const hand = smooth(0.35, 1, p) * (1 - smooth(1.0, 1.14, p));
    if (hand > 0) {
      const ball = toLocal(s.ball);
      const T = trunk(pose);
      const S = add(T.chest, qRot(T.qChest, [m.shoulderJointX, m.shoulderJointY - bind.chest.p[1], 0]));
      const d = norm(mix(pose.rd, norm(sub(ball, S)), hand));
      pose.rh = mix(pose.rh, addScaled(ball, d, -RACKET.sweet), hand);
      pose.rd = d;
    }
    if (st.fade) {
      st.fade.t += dt;
      const u = st.fade.t / st.fade.d;
      if (u >= 1) st.fade = null;
      else pose = lerpPose(st.fade.from, pose, smooth(0, 1, u));
    }
    st.pose = pose;
    st.hop = 0;
    // the feet leave the court with the body and come back under it
    const free = smooth(0, 0.4, p);
    for (const [n, at, pitch, sx] of [['R', a.fr, a.pr, 1], ['L', a.fl, a.pl, -1]]) {
      const was = s.feet[n];
      const w = o(at);
      st.feet[n] = {
        x: lerp(was.x, st.root[0] + w[0], free), z: lerp(was.z, st.root[1] + w[2], free),
        yaw: was.yaw + wrap(yaw - 0.08 * sx - was.yaw) * free,
        lift: Math.max(0, lerp(was.lift, w[1], free)), pitch: lerp(was.pitch, pitch, free), step: null, air: true,
      };
    }
    return { pose, hand, contact: Math.abs(after) < 0.02 };
  }

  // -------------------------------------------------------------------- serve

  function updateServe(dt) {
    const s = st.serve;
    s.t += dt;
    if (!s.struck && st.ball) {
      // the toss goes straight up; any sideways motion means it has been hit
      const b = st.ball;
      const col = s.column || (s.column = [b[0], b[2]]);
      if (Math.hypot(b[0] - col[0], b[2] - col[1]) > 0.12) {
        s.struck = true;
        if (Math.abs(s.t - serveContactT) > 0.03) startFade(0.05);
        s.t0 = s.t; // contact time
        s.ball = [col[0], s.lastY, col[1]];
        st.gazeHold = { at: s.ball, t: 0.12 };
      } else {
        s.lastY = Math.min(b[1], serveContactHeight);
        const y = s.t < serveContactT ? serveContactHeight : s.lastY;
        s.ball = [col[0], clamp(y, 1.7, 3.2), col[1]];
      }
    }
    if (s.struck && s.t - s.t0 > 1.2) { st.serve = null; st.lunge = st.shift; }
    if (!s.struck && s.t > 3) st.serve = null;
  }
  /**
   * Before the toss: the free hand pushes the ball down, it comes back, and after
   * RITUAL_BOUNCES it rests in the hand. Returns where the hand is; sets st.held.
   */
  function bounceBall(dt) {
    const at = [-0.12 * k, 0, -0.56 * k];
    const was = st.ritual;
    if (st.waiting > 0.45) st.ritual += dt;
    const n = Math.floor(st.ritual / RITUAL_CYCLE);
    st.tapped = false;
    if (st.waiting <= 0.45 || n >= RITUAL_BOUNCES) return null;
    const u = st.ritual - n * RITUAL_CYCLE;
    const low = 0.74 * k;
    const top = 0.92 * k;
    const [push, down, up] = [0.13, 0.31, 0.7];
    let y;
    if (u < push) y = lerp(top, low, (u / push) ** 2);
    else if (u < down) { // thrown down at about 3 m/s
      const t = u - push;
      const T = down - push;
      y = low + ((0.035 - low + 0.5 * G * T * T) / T) * t - 0.5 * G * t * t;
    } else if (u < up) { // and back up into the waiting hand
      const t = u - down;
      const T = up - down;
      y = 0.035 + ((low - 0.035 + 0.5 * G * T * T) / T) * t - 0.5 * G * t * t;
    } else y = lerp(low, top, smooth(up, RITUAL_CYCLE, u));
    if (was - n * RITUAL_CYCLE < down && u >= down) st.tapped = true;
    const palm = u < push || u >= up ? y : lerp(low, low + 0.06, Math.sin((Math.PI * (u - push)) / (up - push)));
    return { ball: [at[0], y, at[2]], hand: [at[0], palm + 0.055, at[2] + 0.03] };
  }

  function servePhase(s) {
    if (s.struck) {
      const u = clamp((s.t - s.t0) / 0.72, 0, 1);
      return 2 - (1 - u) ** 1.8;
    }
    return Math.min(s.t / (serveContactT - 0.025), 1); // up there a touch early, then wait
  }

  // --------------------------------------------------------------- locomotion

  function trunk(pose) {
    const qPel = qBody(...pose.prot);
    const P = [pose.pel[0], m.hipJointY + pose.pel[1], pose.pel[2]];
    const qSpine = qMul(qPel, qBody(pose.crot[0] * 0.45, pose.crot[1] * 0.5, pose.crot[2] * 0.5));
    const qChest = qMul(qPel, qBody(...pose.crot));
    const spine = add(P, qRot(qPel, sub(bind.spine.p, bind.pelvis.p)));
    const chest = add(spine, qRot(qSpine, sub(bind.chest.p, bind.spine.p)));
    return { P, qPel, spine, qSpine, chest, qChest };
  }

  /**
   * The run cycle for the speed of this frame: `stride` (m, two steps), the share `duty`
   * of it that a foot is down, how far the body `passes` over that foot, and where in the
   * cycle the legs are (st.phase; the right foot comes down at 0, the left one at 0.5).
   */
  function gait(dt) {
    const speed = Math.hypot(st.vel[0], st.vel[1]);
    const running = speed > 0.7;
    const heading = Math.atan2(-st.vel[0], -st.vel[1]);
    // 0 backwards or sideways .. 1 forwards; a player who stops keeps the last one
    const straight = running ? Math.cos(wrap(heading - st.face)) * 0.5 + 0.5 : st.gait.straight;
    const stride = (0.85 + 0.5 * speed) * lerp(0.62, 1, straight) * k;
    const duty = Math.min(0.62, (0.95 * lerp(0.75, 1, straight) * k) / stride);
    st.gait = { speed, running, straight, stride, duty, passes: stride * duty };
    if (running) st.phase = (st.phase + (speed * dt) / stride) % 1;
    st.stood = running ? 0 : st.stood + dt;
    const bob = bounce();
    st.bob += clamp(bob - st.bob, -BOB * dt, BOB * dt);
  }

  /**
   * How far the body is above its middle height in the cycle (m). A runner is highest
   * between two steps and lowest over the foot that carries: a thrown body's arc while
   * both feet are off, and a give and push of the leg that joins it without a kink. A
   * walker, who always has a foot down, is highest over that foot.
   */
  function bounce() {
    const { speed, straight, duty } = st.gait;
    const down = 2 * duty; // share of a step with a foot on the court
    const u = (2 * st.phase) % 1;
    const walk = 0.012 * Math.cos(TAU * (u - duty));
    const runs = smooth(0.52, 0.42, duty);
    if (runs === 0) return walk * k;
    // from the lowest to the highest point: about three times what a runner does, because the camera
    // is far away and a body seen from behind and above shows little of it
    const swing = (0.08 + 0.16 * smooth(2, 7, speed)) * lerp(0.6, 1, straight);
    const air = Math.max(1 - down, 0.02);
    const arc = swing / (1 + (4 * down) / (Math.PI * air));
    const run = u < down
      ? -(swing - arc) * Math.sin((Math.PI * u) / down)
      : arc * (1 - (2 * ((u - down) / air) - 1) ** 2);
    return lerp(walk, run, runs) * k;
  }

  function locomotionPose() {
    const w = st.run;
    const speed = Math.hypot(st.vel[0], st.vel[1]);
    const v = Math.min(speed / 6, 1.15) * w;
    const cy = Math.cos(st.face);
    const sy = Math.sin(st.face);
    // velocity seen from the turned pelvis
    const fwd = (-st.vel[1] * cy - st.vel[0] * sy) / 6 * w;
    const right = (st.vel[0] * cy - st.vel[1] * sy) / 6 * w;
    const c = TAU * st.phase;
    const breathe = Math.sin(st.time * 3.1) * 0.006 * (1 - w);
    const swing = Math.cos(c); // + when the right leg is in front

    const pose = {
      ...READY,
      pel: [0, lerp(READY.pel[1] + breathe, -0.07 + st.bob, w), lerp(READY.pel[2], 0, w)],
      prot: [st.face + swing * 0.13 * v, lerp(READY.prot[1], 0.1, w) + fwd * 0.14, right * 0.12],
      crot: [-st.face * 0.42 - swing * 0.3 * v, lerp(READY.crot[1], 0.08, w), 0],
    };
    if (w > 0.01) {
      // arms swing with the chest: racket arm quieter than the free arm
      const T = trunk(pose);
      const inChest = (x, y, z) => add(T.chest, qRot(T.qChest, [x * k, (y + 0.258) * k, z * k]));
      const r = -swing; // right arm forward with the left leg
      const runPose = {
        ...pose,
        rh: inChest(0.27 - 0.05 * r, -0.3 + 0.07 * r * v, -0.21 - 0.15 * r * v),
        rd: qRot(T.qChest, [-0.28, 0.86, -0.42 - 0.25 * r * v]),
        rn: qRot(T.qChest, [-0.95, -0.25, 0.1]),
        re: qRot(T.qChest, [0.55, -0.45, 0.75]),
        lh: inChest(-0.25 - 0.07 * r, -0.29 - 0.12 * r * v, -0.18 + 0.24 * r * v),
        le: qRot(T.qChest, [-0.4, -0.45, 0.8]),
        grip: 0,
        lr: 0,
      };
      return lerpPose(pose, runPose, smooth(0.05, 0.8, w));
    }
    return pose;
  }

  // -------------------------------------------------------------- composition

  function compose(dt) {
    gait(dt);
    let pose = locomotionPose();
    let ball = null; // where the strings have to be at contact
    let hand = 0; // how strongly the racket is pulled on to it
    let body = 0; // how much of the lunge is in effect
    let rise = 1; // a crouch under a low overhead is over soon after the hit
    let sweet = null;
    let feet = 0; // weight of the authored stance

    const overlay = (mo, p, w) => {
      const a = mo.pose(p);
      // while running the legs keep running: only part of the hip turn is used
      const legs = 1 - 0.7 * st.run;
      const b = lerpPose(pose, a, w);
      b.prot[0] = lerp(pose.prot[0], a.prot[0], w * legs);
      b.crot[0] = lerp(pose.crot[0], a.crot[0] + (a.prot[0] - b.prot[0]) * w, w);
      b.pel = mix(pose.pel, a.pel, w * legs);
      pose = b;
      feet = w * (1 - st.run);
      sweet = mo.sweet || (mo.sweet = addScaled(mo.pose(1).rh, norm(mo.pose(1).rd), RACKET.sweet));
    };

    const s = st.swing;
    const sv = st.serve;
    if (s) {
      const p = swingPhase(s);
      const w = s.t > s.tc + FOLLOW_T ? 1 - smooth(0, RECOVER_T, s.t - s.tc - FOLLOW_T) : 1;
      overlay(s.mo, p, w);
      ball = s.ball && toLocal(s.ball);
      hand = p < 1 ? smooth(0.3, 1, p) : 1 - smooth(1.02, 1.6, p);
      body = p < 1 ? smooth(-0.6, 0.85, p) : w;
      if (sweet[1] > 2) rise = 1 - smooth(1.02, 1.45, p);
    } else if (sv) {
      const p = servePhase(sv);
      let mo = sv.mo;
      if (sv.blend < 1) {
        // another serve than the toss promised: slide over to it
        sv.blend = Math.min(1, sv.blend + dt / 0.12);
        const u = smooth(0, 1, sv.blend);
        const was = sv.was;
        mo = { pose: (q) => lerpPose(was.pose(q), sv.mo.pose(q), u) };
      }
      const w = sv.struck ? 1 - smooth(0.8, 1.2, sv.t - sv.t0) : 1;
      overlay(mo, p, w);
      ball = sv.ball && toLocal(sv.ball);
      hand = p < 1 ? smooth(0.82, 0.985, p) : 1 - smooth(1.01, 1.25, p);
      body = p < 1 ? smooth(0.7, 0.985, p) : 1 - smooth(1.1, 1.6, p);
    } else if (st.waiting > 0) {
      const p = -1 + 0.72 * smooth(0, 0.7, st.waiting);
      overlay(SERVES.flat, p, smooth(0, 0.3, st.waiting));
      const b = bounceBall(dt);
      const w = smooth(0.2, 0.45, st.waiting) * (b ? 1 : 1 - smooth(0, 0.35, st.ritual - RITUAL_BOUNCES * RITUAL_CYCLE));
      if (w > 0) { // bent over the ball
        const lh = b ? b.hand : [-0.12 * k, 0.97 * k, -0.53 * k];
        pose = { ...pose };
        pose.lh = mix(pose.lh, lh, w);
        pose.le = mix(pose.le, [-0.8, 0.1, 0.55], w);
        pose.lr = lerp(pose.lr, 0.1, w);
        pose.prot = add(pose.prot, [0.35 * w, 0.2 * w, 0]);
        pose.crot = add(pose.crot, [0.2 * w, 0.2 * w, 0]);
      }
      st.bouncing = b && b.ball;
    } else if (st.prep.p > -0.99) {
      const mo = strokeMotion('topspin', st.prep.fh, st.prep.kind);
      overlay(mo, st.prep.p, smooth(-1, -0.75, st.prep.p));
    }

    if (st.fade) {
      st.fade.t += dt;
      const u = st.fade.t / st.fade.d;
      if (u >= 1) st.fade = null;
      else pose = lerpPose(st.fade.from, pose, smooth(0, 1, u));
    }
    st.pose = pose; // before ball matching, which is re-applied on top of any fade

    // --- ball matching: move the body part of the way, the arm the rest -----
    let gap = null;
    if (ball && sweet) {
      gap = sub(ball, sweet);
      const h = Math.hypot(gap[0], gap[2]);
      const far = h > 1e-6 ? (clamp(h - 0.14, 0, 10) / h) * 0.6 : 0;
      const cap = Math.min(1, 1.15 / Math.max(1e-6, h * far));
      // jammed: the body gets out of the ball's way instead of the arm folding
      const inside = sweet[1] < 2 && gap[0] * sweet[0] < 0 ? clamp(gap[0], -0.5, 0.5) : 0;
      // a smash above arm's length is a real jump, up to what legs can do
      const leap = s && sweet[1] > 2 ? clamp(gap[1] - 0.35, 0, 0.42) * 0.95 : 0;
      const target = [
        inside || gap[0] * far * cap,
        clamp(gap[1], -0.55, 0) * (sweet[1] > 2 ? 0.55 : 0.42) + clamp(gap[1] - 0.2, 0, 0.8) * 0.34 + leap,
        gap[2] * far * cap,
      ];
      st.lunge = mix(st.lunge, target, follow(0.03, dt));
    } else {
      st.lunge = mix(st.lunge, [0, 0, 0], follow(0.12, dt));
    }
    const shift = scale(st.lunge, ball ? body : 1);
    if (rise < 1) shift[1] *= rise;
    st.shift = shift;
    pose = { ...pose };
    pose.pel = add(pose.pel, shift);
    for (const ch of ['rh', 'lh']) pose[ch] = add(pose[ch], shift);
    if (gap && hand > 0) {
      const rest = scale(sub(gap, shift), hand);
      pose.rh = add(pose.rh, rest);
      pose.lh = add(pose.lh, scale(rest, 0.25));
      // low balls drop the racket head, high ones raise it, wide ones stretch
      const wide = Math.sign(gap[0] || 1) * smooth(0.25, 1.1, Math.abs(gap[0])) * 0.5;
      const d0 = norm(pose.rd);
      const upright = Math.abs(d0[1]) > 0.8 ? 0.25 : 1;
      const d1 = norm(add(d0, scale([wide * upright, clamp(gap[1] * 0.95, -0.7, 0.9) * upright, 0], hand)));
      const grip = addScaled(pose.rh, d0, RACKET.sweet);
      pose.rh = addScaled(grip, d1, -RACKET.sweet);
      pose.rd = d1;
      // lean towards the ball as well
      pose.crot = add(pose.crot, scale([0, clamp(-gap[1], -0.2, 0.5) * 0.5, clamp(gap[0], -1.2, 1.2) * 0.16], hand));
    }

    // --- short overlays ------------------------------------------------------
    st.hop = 0;
    if (st.split > 0 && !s && !sv) {
      const u = 1 - st.split / 0.42;
      const air = Math.sin(clamp((u - 0.2) / 0.45, 0, 1) * Math.PI);
      const load = Math.sin(clamp(u / 0.25, 0, 1) * Math.PI) * 0.4 + Math.sin(clamp((u - 0.6) / 0.4, 0, 1) * Math.PI);
      st.hop = air * 0.055 * (1 - st.run);
      pose.pel[1] += st.hop - load * 0.05;
      pose.rh[1] += st.hop * 0.6; pose.lh[1] += st.hop * 0.6;
    }
    if (st.slide > 0 && !s && !sv) {
      const u = Math.sin((1 - st.slide / 0.5) * Math.PI);
      pose.pel[1] -= u * 0.12;
      pose.prot[1] -= u * 0.12;
    }
    // the weight of the body: into a start, back and down into a stop, inwards
    // into a turn. The strings have their own business during a stroke.
    if (!s && !sv) {
      const free = 1 - smooth(-0.7, 0, st.prep.p);
      const [lx, lz] = st.lean;
      const cy = Math.cos(st.face);
      const sy = Math.sin(st.face);
      const back = (lz * cy + lx * sy) * free; // seen from the turned pelvis
      const side = (lx * cy - lz * sy) * free;
      pose.prot = add(pose.prot, [0, -back * 0.24, side * 0.24]);
      pose.crot = add(pose.crot, [0, -back * 0.1, side * 0.08]);
      pose.pel[1] -= Math.max(0, back) * 0.07 + Math.abs(side) * 0.03;
    }
    if (st.celebrate && !s && !sv) celebratePose(pose);
    return { pose, feet, shift, hand: ball ? hand : 0, contact: ball && hand > 0.98 };
  }

  function celebratePose(pose) {
    const { t, kind } = st.celebrate;
    const take = (to, w) => {
      for (const ch of Object.keys(to)) pose[ch] = CHANNELS[ch] === 1 ? lerp(pose[ch], to[ch], w) : mix(pose[ch], to[ch], w);
    };
    if (kind === 'down') { // the point is lost: head and shoulders drop, the racket hangs
      const sag = Math.sin(t * 2.2) * 0.012;
      take({
        pel: [0.02, -0.05 + sag, 0.03], prot: [0, 0.1, 0.02], crot: [0.06, 0.34, 0.03],
        lh: [-0.3, 0.74 + sag, -0.1], le: [-0.6, -0.2, 0.7], rh: [0.33, 0.72 + sag, -0.08],
        rd: [0.12, -0.72, -0.62], rn: [-0.95, 0, 0], re: [0.6, -0.2, 0.75], grip: 0, lr: 0,
      }, smooth(0, 0.45, t) * (1 - smooth(1.6, 2.1, t)));
      return;
    }
    // A fist pump of the right arm: the fist goes up in front of the shoulder and the
    // elbow pulls it down hard, twice, or three times and from higher up for a game.
    // The body tightens with every pull; the left arm just hangs, and the racket points
    // away from the face.
    const big = kind === 'big';
    let up = smooth(0.02, 0.2, t); // 1 = fist raised, 0 = pulled down
    for (const at of big ? [0.24, 0.62, 1.0] : [0.24, 0.62]) {
      if (t > at) up = 1 - smooth(at, at + 0.11, t) + 0.8 * smooth(at + 0.17, at + 0.34, t) * (at < (big ? 1 : 0.62));
    }
    const pull = (1 - up) * smooth(0.1, 0.24, t);
    const high = big ? 0.28 : 0.2;
    take({
      pel: [0.01, -0.03 - 0.07 * pull, 0], prot: [0.08, 0.06 + 0.05 * pull, 0], crot: [0.16, -0.04 + 0.16 * pull, -0.02],
      rh: [0.33 + 0.05 * up, 1.2 + high * up, -0.27 - 0.05 * up], re: [0.25, -0.7, 1 - 0.5 * up],
      rd: [0.62 + 0.1 * pull, 0.75 - 0.3 * pull, -0.2 - 0.25 * pull], rn: [-0.9, 0, -0.35],
      lh: [-0.3, 0.8 - 0.03 * pull, -0.06], le: [-0.5, -0.2, 0.8], grip: 0, lr: 0,
    }, smooth(0, 0.18, t) * (1 - smooth(1.35, 1.7, t)));
  }

  // --------------------------------------------------------------------- feet

  function resetFeet() {
    const mk = (h) => ({
      x: st.root[0] + h[0], z: st.root[1] + h[1], yaw: h[2], lift: 0, pitch: 0, step: null, air: false,
    });
    st.feet = { R: mk(READY.fr), L: mk(READY.fl) };
    st.touch = { R: { up: false, peak: 0 }, L: { up: false, peak: 0 } };
    st.flight = 0;
  }

  function updateFeet(dt, pose, stance, shift) {
    if (!st.feet) resetFeet();
    const { speed, running, straight, stride, duty, passes } = st.gait;
    const F = st.feet;
    if (running) {
      const dir = [st.vel[0] / speed, st.vel[1] / speed];
      for (const [name, off, sx] of [['R', 0, 1], ['L', 0.5, -1]]) {
        const f = F[name];
        const u = (st.phase + off) % 1;
        const base = 0.075 * k * sx;
        const lateral = [Math.cos(st.face) * base, -Math.sin(st.face) * base];
        const yaw = st.face - 0.1 * sx;
        if (u < duty) {
          if (f.air) { f.air = false; f.lift = 0; }
          f.step = null;
          const roll = u / duty;
          f.pitch = lerp(-0.22, 0, smooth(0, 0.25, roll)) * straight + smooth(0.55, 1, roll) * 0.75;
        } else {
          const w = (u - duty) / (1 - duty);
          if (!f.air) { f.air = true; f.from = [f.x, f.z, f.yaw]; f.w0 = w; }
          const g = clamp((w - f.w0) / Math.max(0.05, 1 - f.w0), 0, 1);
          const ahead = (1 - u) * stride + passes * 0.4; // it comes down a little before the body
          const e = smooth(0, 1, g) * 0.75 + g * 0.25;
          f.x = lerp(f.from[0], st.root[0] + lateral[0] + dir[0] * ahead, e);
          f.z = lerp(f.from[1], st.root[1] + lateral[1] + dir[1] * ahead, e);
          f.yaw = f.from[2] + wrap(yaw - f.from[2]) * smooth(0, 0.7, g);
          const pace = clamp(speed / 6, 0.25, 1.1) * lerp(0.45, 1, straight);
          const up = st.bob;
          // the foot swinging through rises with the body in the flight, and folds less over a low one
          f.lift = (Math.sin(Math.PI * g ** 0.8) * 0.27 * pace + Math.sin(Math.PI * g) * 0.03) * k
            * (1 + 1.5 * Math.min(0, up)) + Math.max(0, up) * 0.8;
          f.pitch = lerp(0.75, -0.2 * straight, smooth(0.25, 0.95, g)) + Math.sin(Math.PI * clamp(g * 1.6, 0, 1)) * 0.55 * pace;
        }
      }
      return;
    }

    // standing: step to where the stance wants the feet, one at a time
    const home = {
      R: mix(READY.fr, pose.fr, stance),
      L: mix(READY.fl, pose.fl, stance),
    };
    const lead = shift[0] >= 0 ? 'R' : 'L';
    const reachOut = Math.hypot(shift[0], shift[2]);
    const want = {};
    for (const n of ['R', 'L']) {
      const g = reachOut < 0.05 ? 1 : n === lead ? 1.36 : 0.3;
      want[n] = [
        st.root[0] + home[n][0] * k + shift[0] * g, st.root[1] + home[n][1] * k + shift[2] * g, home[n][2],
      ];
    }
    const err = (n) => Math.hypot(want[n][0] - F[n].x, want[n][1] - F[n].z) + Math.abs(wrap(want[n][2] - F[n].yaw)) * 0.12;
    const order = err('R') > err('L') ? ['R', 'L'] : ['L', 'R'];
    for (const n of order) {
      const f = F[n];
      const other = F[n === 'R' ? 'L' : 'R'];
      if (f.air) { // the run ended with this foot in the air: put it down
        f.air = false;
        f.step = { t: 0, d: 0.13, from: [f.x, f.z, f.yaw], lift0: f.lift, pitch0: f.pitch, h: 0 };
      }
      const e = err(n);
      if (!f.step && e > 0.075 && (!other.step || e > 0.4)) {
        f.step = {
          t: 0, d: clamp(0.12 + 0.14 * e, 0.13, 0.24), from: [f.x, f.z, f.yaw], lift0: 0, pitch0: 0, h: 0.025 + 0.09 * Math.min(e, 0.8),
        };
      }
      if (f.step) {
        const s = f.step;
        s.t += dt;
        const u = clamp(s.t / s.d, 0, 1);
        const e1 = smooth(0, 1, u);
        f.x = lerp(s.from[0], want[n][0], e1);
        f.z = lerp(s.from[1], want[n][1], e1);
        f.yaw = s.from[2] + wrap(want[n][2] - s.from[2]) * e1;
        f.lift = s.lift0 * (1 - e1) + Math.sin(Math.PI * u) * s.h * k;
        f.pitch = s.pitch0 * (1 - e1) + Math.sin(Math.PI * u) * 0.35;
        if (u >= 1) { f.step = null; f.lift = 0; f.pitch = 0; }
      }
    }
  }

  /**
   * Notes the feet that came down in this frame. Lifting a foot to step or run
   * is not a jump: that is the body taking both feet off the court.
   */
  function trackTouchdowns(dt) {
    st.touchdowns.length = 0;
    st.landed += dt;
    const off = (n) => st.feet[n].air || st.ik.legs[n].lift > 0.012;
    // (nor is a runner's heel that comes up behind the body)
    const carried = (n) => (st.feet[n].air || st.stood < 0.4 ? 0 : st.ik.legs[n].lift - st.feet[n].lift);
    st.flight = Math.max(st.flight, Math.min(carried('R'), carried('L')));
    for (const n of ['R', 'L']) {
      const c = st.touch[n];
      if (off(n)) { c.up = true; c.peak = Math.max(c.peak, st.ik.legs[n].lift); continue; }
      if (!c.up) continue;
      const jump = st.flight;
      if (jump > 0.02) {
        st.touchdowns.push({ foot: n, jump: true, height: jump });
        st.landed = 0;
        st.flight = 0;
      } else if (st.landed > 0.09) { // else: the other foot of the same landing
        st.touchdowns.push({ foot: n, jump: false, height: c.peak });
      }
      c.up = false; c.peak = 0;
    }
    if (!off('R') && !off('L')) st.flight = 0;
  }

  // ------------------------------------------------------------------ solvers

  const setBone = (n, p, q, s = 1) => { const b = bones[n]; b.p = p; b.q = q; b.s = s; };

  /** Middle joint of a two-bone chain a -> c, bent towards `pole`. */
  function hinge(a, c, l1, l2, pole) {
    const ac = sub(c, a);
    const d = clamp(len(ac), Math.abs(l1 - l2) + 0.02, l1 + l2 - 1e-4);
    const u = norm(ac);
    const n = perp(pole, u);
    const x = (d * d + l1 * l1 - l2 * l2) / (2 * d);
    return addScaled(addScaled(a, u, x), n, Math.sqrt(Math.max(0, l1 * l1 - x * x)));
  }

  /**
   * Arm whose hand holds a handle. Two things are free: where round the handle
   * the hand sits (`u`) and where the elbow points (`e`). Take the pair that
   * bends the wrist least while the elbow stays near `pole`, searching only
   * near last frame's answer, so the arm never jumps to another solution.
   */
  function gripArm(S, sd, goal, handle, pole, hold = 1) {
    const line = norm(sub(goal, S));
    const want = perp(pole, line);
    const wasU = st.grip[sd];
    const wasE = st.elbow[sd];
    const u0 = perp(wasU || line, handle, line);
    const u1 = cross(handle, u0);
    const e0 = perp(wasE || want, line, want);
    const e1 = cross(line, e0);
    let best = null;
    const attempt = (a, b) => {
      const u = add(scale(u0, Math.cos(a)), scale(u1, Math.sin(a)));
      const e = add(scale(e0, Math.cos(b)), scale(e1, Math.sin(b)));
      let h = add(scale(handle, cos50), scale(u, sin50));
      if (hold < 1) {
        const free = norm(sub(goal, hinge(S, goal, m.upperArmLen, m.forearmLen, e)));
        h = norm(mix(free, h, hold), free);
      }
      let W = addScaled(goal, h, -m.handLen);
      const d = dist(W, S);
      const push = scale(norm(sub(W, S)), clamp(d, minArm, maxArm) - d);
      W = add(W, push);
      const E = hinge(S, W, m.upperArmLen, m.wristLen, e);
      const f = norm(sub(W, E));
      const bend = Math.acos(clamp(dot(f, h), -1, 1));
      const off = Math.acos(clamp(dot(e, want), -1, 1));
      const over = Math.max(0, bend - MAX_WRIST * 0.85);
      const cost = off * off + 0.25 * bend * bend + 25 * over * over;
      if (!best || cost < best.cost) best = { cost, a, b, u, e, h, W, E, f, bend, push };
    };
    attempt(0, 0);
    let step = (wasU ? st.maxSwivel : Math.PI) / 2;
    for (let i = 0; i < 6; i++, step /= 2) {
      const { a, b } = best;
      for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) if (x || y) attempt(a + x * step, b + y * step);
    }
    // whatever is left over a wrist's range, the hand gives instead
    if (best.bend > MAX_WRIST) {
      const h = norm(add(scale(best.f, Math.sin(best.bend - MAX_WRIST)), scale(best.h, Math.sin(MAX_WRIST))));
      best.W = addScaled(add(goal, best.push), h, -m.handLen);
      best.E = hinge(S, best.W, m.upperArmLen, m.wristLen, best.e);
      best.f = norm(sub(best.W, best.E));
    }
    return { ...best, target: add(goal, best.push) };
  }

  /** Limit how fast an elbow may swing round the shoulder-hand line. */
  function steadyPole(S, sd, target, pole) {
    const line = norm(sub(target, S));
    const want = perp(pole, line);
    const had = perp(st.elbow[sd] || want, line, want);
    const a = Math.acos(clamp(dot(want, had), -1, 1));
    const out = a <= st.maxSwivel ? want : norm(add(
      scale(had, Math.sin(a - st.maxSwivel)), scale(want, Math.sin(st.maxSwivel)),
    ), want);
    st.elbow[sd] = out;
    return out;
  }

  function solveArm(S, sd, target, handle, pole, T, roll, hold = 1) {
    // `target` is the middle of the palm; the wrist sits behind it
    const L1 = m.upperArmLen;
    const L2 = m.wristLen;
    if (!handle) {
      const near = minReach - dist(target, S); // hand tucked into the shoulder
      if (near > 0) target = addScaled(target, norm(sub(target, S), [0, -1, 0]), near);
    }
    let W; let E; let f;
    if (!handle) {
      // free hand: in line with the forearm
      const over = dist(target, S) - (maxArm + m.handLen);
      if (over > 0) target = addScaled(target, norm(sub(target, S)), -over);
      pole = steadyPole(S, sd, target, pole);
      E = hinge(S, target, L1, m.forearmLen, pole);
      f = norm(sub(target, E));
      W = addScaled(E, f, L2);
    } else {
      const arm = gripArm(S, sd, target, handle, pole, hold);
      ({ W, E, f, target } = arm);
      pole = arm.e;
      st.grip[sd] = arm.u;
      st.elbow[sd] = arm.e;
    }
    const hdir = norm(sub(target, W));
    const up = norm(sub(S, E));
    const z = perp(pole, up); // elbows point along the pole, forearms fold away
    const qArm = qFrameYZ(up, z);
    const fold = perp(sub(up, scale(f, -1)), f, z); // back of the elbow, seen from the forearm
    const bend = clamp(1 - dot(scale(up, -1), f), 0, 1);
    const zf = norm(mix(perp(z, f, z), fold, smooth(0.0, 0.05, bend)));
    const qFore = qFrameYZ(scale(f, -1), zf);
    const bindDir = qRot(bind[`arm0${sd}`].q, [0, -1, 0]);
    const swingOnly = qMul(qMul(T.qChest, qFromTo(bindDir, qRot(qInv(T.qChest), scale(up, -1)))), bind[`arm0${sd}`].q);
    setBone(`arm0${sd}`, S, swingOnly);
    setBone(`armMid${sd}`, S, qSlerp(swingOnly, qArm, 0.5));
    setBone(`arm${sd}`, S, qArm);
    setBone(`elbow${sd}`, E, qSlerp(qArm, qFore, 0.5));
    setBone(`fore${sd}`, E, qFore);
    // shoulder girdle follows part of the arm's swing
    const rest = qMul(T.qChest, bind[`arm0${sd}`].q);
    setBone(`clav${sd}`, S, qMul(qSlerp(rest, swingOnly, 0.38), qInv(bind[`arm0${sd}`].q)));

    let qWrist;
    if (handle) {
      const qHand = qFrameYZ(handle, scale(perp(hdir, handle), -1));
      const x = qRot(qHand, [1, 0, 0]);
      const y = scale(f, -1);
      const xf = perp(x, y, qRot(qFore, [1, 0, 0]));
      // frame with the forearm's axis and the back of the hand facing out
      const zW = [xf[1] * y[2] - xf[2] * y[1], xf[2] * y[0] - xf[0] * y[2], xf[0] * y[1] - xf[1] * y[0]];
      qWrist = qFrameYZ(y, zW);
      setBone(`hand${sd}`, target, qHand);
    } else {
      qWrist = qMul(qFore, qAxis([0, 1, 0], roll));
    }
    setBone(`foreMid${sd}`, E, qSlerp(qFore, qWrist, 0.5));
    setBone(`wrist${sd}`, W, qWrist);
    return { S, E, W, target, qWrist };
  }

  function solveLeg(sd, T, foot) {
    const sx = sd === 'R' ? 1 : -1;
    const H = add(T.P, qRot(T.qPel, [sx * m.pelvisHalfWidth, 0, 0]));
    const gx = foot.x - st.root[0];
    const gz = foot.z - st.root[1];
    const fwd = [-Math.sin(foot.yaw), 0, -Math.cos(foot.yaw)];
    const right = [Math.cos(foot.yaw), 0, -Math.sin(foot.yaw)];
    const pivotY = 0.02 * k;
    const ankleAt = (pitch, lift) => {
      if (pitch >= 0) { // heel up: roll over the ball of the foot
        const b = m.ballOfFoot;
        const h = m.ankleHeight - pivotY;
        const c = Math.cos(pitch);
        const s = Math.sin(pitch);
        return [
          gx + fwd[0] * (b - b * c + h * s), pivotY + lift + h * c + b * s, gz + fwd[2] * (b - b * c + h * s),
        ];
      }
      const b = 0.055 * k; // toes up: roll over the heel
      const c = Math.cos(pitch);
      const s = Math.sin(pitch);
      return [
        gx + fwd[0] * (-b + b * c + m.ankleHeight * s),
        lift + m.ankleHeight * c - b * s,
        gz + fwd[2] * (-b + b * c + m.ankleHeight * s),
      ];
    };
    let pitch = foot.pitch;
    let lift = foot.lift + st.hop;
    let A = ankleAt(pitch, lift);
    if (dist(H, A) > maxLeg) {
      // out of reach: first the heel comes up, then the foot leaves the ground
      let lo = pitch;
      let hi = Math.max(pitch, 1.05);
      if (dist(H, ankleAt(hi, lift)) <= maxLeg) {
        for (let i = 0; i < 9; i++) {
          const mid = (lo + hi) / 2;
          if (dist(H, ankleAt(mid, lift)) > maxLeg) lo = mid; else hi = mid;
        }
        pitch = hi;
        A = ankleAt(pitch, lift);
      } else {
        pitch = hi;
        A = ankleAt(pitch, lift);
        const pulled = addScaled(H, norm(sub(A, H)), maxLeg);
        lift += Math.max(0, pulled[1] - A[1]);
        A = pulled;
      }
    }
    let knees = add(scale(fwd, 0.65), scale(qRot(T.qPel, [sx * 0.12, 0, -1]), 0.55));
    let K = hinge(H, A, m.thighLen, m.shinLen, knees);
    if (st.dive && K[1] < KNEE_R * k) { // on the ground the knee gives way outwards
      const out = qRot(T.qPel, [sx, 0, 0]);
      const down = knees;
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 8; i++) {
        const u = (lo + hi) / 2;
        const pole = mix(down, add(scale(out, 1.2), [0, 0.5, 0]), u);
        if (hinge(H, A, m.thighLen, m.shinLen, pole)[1] < KNEE_R * k) lo = u; else hi = u;
      }
      knees = mix(down, add(scale(out, 1.2), [0, 0.5, 0]), hi);
      K = hinge(H, A, m.thighLen, m.shinLen, knees);
    }
    const up = norm(sub(H, K));
    const qThigh = qFrameYZ(up, scale(perp(knees, up), -1));
    const sUp = norm(sub(K, A));
    const qShin = qFrameYZ(sUp, scale(perp(knees, sUp), -1));
    const swingOnly = qMul(T.qPel, qFromTo([0, -1, 0], qRot(qInv(T.qPel), scale(up, -1))));
    setBone(`hipHalf${sd}`, H, qSlerp(T.qPel, swingOnly, 0.5));
    setBone(`thigh0${sd}`, H, swingOnly);
    setBone(`thigh${sd}`, H, qThigh);
    setBone(`knee${sd}`, K, qSlerp(qThigh, qShin, 0.5));
    setBone(`shin${sd}`, K, qShin);
    const flat = qFrameYZ([0, 1, 0], scale(fwd, -1));
    const qFoot = qMul(qAxis(right, -pitch), flat);
    setBone(`foot${sd}`, A, qFoot);
    // toes stay flat on the court while the heel is up
    const toe = add(A, qRot(qFoot, [0, pivotY - m.ankleHeight, -m.ballOfFoot]));
    const onGround = clamp(1 - toe[1] / (0.09 * k), 0, 1);
    setBone(`toe${sd}`, toe, qSlerp(qFoot, flat, pitch > 0 ? onGround * 0.92 : 0));
    return { H, K, A, lift, pitch };
  }

  function solve({ pose, feet, shift, contact, hand }, dt) {
    if (!st.dive) updateFeet(dt, pose, feet, shift);
    // keep the pelvis low enough for a planted wide stance (a runner's leg comes off the
    // court instead: the heel rises behind the body)
    let top = Infinity;
    if (pose.pel[1] < 0.02) {
      for (const [n, sx] of [['R', 1], ['L', -1]]) {
        const f = st.feet[n];
        if (f.step || f.air) continue;
        const c = Math.cos(pose.prot[0]);
        const s = Math.sin(pose.prot[0]);
        const dx = f.x - st.root[0] - pose.pel[0] - sx * m.pelvisHalfWidth * c;
        const dz = f.z - st.root[1] - pose.pel[2] + sx * m.pelvisHalfWidth * s;
        const h = Math.sqrt(Math.max(0.12, maxLeg * maxLeg - dx * dx - dz * dz)) + m.ankleHeight + 0.012 * k;
        top = Math.min(top, h - m.hipJointY);
      }
    }
    const lower = Math.max(0, pose.pel[1] - top) * (1 - st.run);
    // a run does not end or turn with a drop: its last foot gives way until the body is down
    const most = st.stood < 0.4 ? SINK * dt : Infinity;
    st.lower += clamp(lower - st.lower, -most, most);
    if (st.lower > 0) {
      const drop = [0, -st.lower, 0];
      pose.pel = add(pose.pel, drop);
      if (!contact) { pose.rh = add(pose.rh, drop); pose.lh = add(pose.lh, drop); }
    }

    let T = trunk(pose);
    let D = norm(pose.rd);
    const shoulder = (sd, sx, target) => {
      const local = [sx * m.shoulderJointX, m.shoulderJointY - bind.chest.p[1], 0];
      const S = add(T.chest, qRot(T.qChest, local));
      // the shoulder blade lifts and slides towards where the arm goes
      const to = qRot(qInv(T.qChest), sub(target, S));
      const up = smooth(0.05, 0.6, to[1] / k) * 0.055 * k;
      const fw = smooth(0.15, 0.6, -to[2] / k) * 0.03 * k;
      const inw = smooth(0.05, 0.5, (-to[0] * sx) / k) * 0.03 * k;
      return add(S, qRot(T.qChest, [-sx * inw, up, -fw - inw * 0.6]));
    };
    let SR = shoulder('R', 1, pose.rh);
    if (contact) {
      // still out of reach at the hit: let the whole body give a little more
      const over = dist(SR, pose.rh) - (maxArm + m.handLen * 0.93);
      if (over > 0) {
        const d = norm(sub(pose.rh, SR));
        pose.pel = addScaled(pose.pel, [d[0], d[1] * 0.8, d[2]], Math.min(over * 1.15, 0.3));
        T = trunk(pose);
        SR = shoulder('R', 1, pose.rh);
      }
    }

    setBone('pelvis', T.P, T.qPel);
    setBone('spine', T.spine, T.qSpine);
    setBone('chest', T.chest, T.qChest);

    // keep the wrist human: turn the racket towards the forearm where a pose
    // (or a stretch for the ball) asks for more, holding the sweet spot still
    // while it matters and the hand otherwise
    let rh = pose.rh;
    // fast swings must not cut the corner through the shoulder
    const close = (0.38 * k - dist(rh, SR)) * (1 - hand);
    if (close > 0) rh = addScaled(rh, norm(sub(rh, SR)), close);
    const turn = (S, sd, at, pole) => {
      const { f } = gripArm(S, sd, at, D, pole);
      const a = Math.acos(clamp(dot(D, f), -1, 1));
      if (a <= MAX_RACKET_ANGLE) return;
      const D2 = norm(add(scale(f, Math.sin(a - MAX_RACKET_ANGLE)), scale(D, Math.sin(MAX_RACKET_ANGLE))));
      rh = add(rh, scale(sub(D, D2), RACKET.sweet * hand));
      D = D2;
    };
    for (let i = 0; i < 4; i++) {
      turn(SR, 'R', rh, pose.re);
      if (pose.grip > 0.9) {
        const at = addScaled(rh, D, pose.at);
        turn(shoulder('L', -1, at), 'L', at, pose.le);
      }
    }
    const right = solveArm(SR, 'R', rh, D, pose.re, T, 0);
    setBone('racket', right.target, racketQuat(D, pose.rn));
    const onRacket = addScaled(right.target, D, pose.at);
    const lt = mix(pose.lh, onRacket, smooth(0, 1, pose.grip));
    const SL = shoulder('L', -1, lt);
    const holds = pose.grip > 0.6;
    const left = solveArm(SL, 'L', lt, holds ? D : null, pose.le, T, pose.lr, smooth(0.55, 1, pose.grip));
    setBone('openL', left.W, left.qWrist, holds ? 1e-4 : 1);
    if (!holds) setBone('handL', left.target, left.qWrist, 1e-4);

    const legR = solveLeg('R', T, st.feet.R);
    const legL = solveLeg('L', T, st.feet.L);
    solveHead(T, dt);
    st.ik.sweet = addScaled(right.target, D, RACKET.sweet);
    st.ik.legs = { R: legR, L: legL };
    st.ik.arms = { R: right, L: left };
    // the server's ball: on its way to the court and back, or in the hand
    st.held = !st.server || st.serve || st.dive ? null
      : toCourt(st.waiting > 0 && st.bouncing ? st.bouncing : add(left.target, [0, 0.0, -0.05]));
  }

  /** Racket frame: +y along the shaft, face normal along -z. */
  function racketQuat(D, n) {
    return qFrameYZ(D, scale(perp(n, D), -1));
  }

  function solveHead(T, dt) {
    const base = add(T.chest, qRot(T.qChest, sub(bind.neck.p, bind.chest.p)));
    let at = null;
    if (st.celebrate) at = st.celebrate.kind === 'down' ? [0.1, 0, -2.2] : [0, 1.75, -12]; // the head goes with the mood
    else if (st.waiting > 0 && st.bouncing) at = scale(st.bouncing, 1);
    else if (st.gazeHold) {
      at = toLocal(st.gazeHold.at);
      st.gazeHold.t -= dt;
      if (st.gazeHold.t <= 0) st.gazeHold = null;
    } else if (st.ball) at = ballNow();
    if (!at) at = [0, 1.5, -12];
    const d = sub(at, add(base, [0, 0.17 * k, 0]));
    const dir = norm(d);
    const dirC = qRot(qInv(T.qChest), dir);
    const yaw = clamp(Math.atan2(-dirC[0], -dirC[2]), -1.25, 1.25);
    const pitch = clamp(-Math.atan2(dirC[1], Math.hypot(dirC[0], dirC[2])), -0.85, 0.75);
    st.gaze[0] += (yaw - st.gaze[0]) * follow(0.07, dt);
    st.gaze[1] += (pitch - st.gaze[1]) * follow(0.07, dt);
    const qNeck = qMul(T.qChest, qBody(st.gaze[0] * 0.45, st.gaze[1] * 0.4, 0));
    const qHead = qMul(T.qChest, qBody(st.gaze[0], st.gaze[1], 0));
    setBone('neck', base, qNeck);
    setBone('head', add(base, qRot(qNeck, sub(bind.head.p, bind.neck.p))), qHead);
  }

  // ---------------------------------------------------------------------- API

  return {
    bones,
    bind,
    state: st,
    serveContactT,

    startSwing,
    startDive,
    /** The toss goes up for a 'flat', 'topspin' (kick) or 'slice' serve. */
    startServe(kind) {
      startFade(0.07);
      st.server = false;
      st.lunge = st.shift;
      st.serve = {
        t: 0, struck: false, ball: null, column: null, lastY: TOSS_FROM, mo: SERVES[kind] || SERVES.flat, was: null, blend: 1,
      };
      st.swing = null; st.waiting = 0; st.celebrate = null; st.wish = null; st.prep.p = -1;
    },
    /** What the serve turned out to be; may differ from what the toss promised. */
    serveAs(kind) {
      const s = st.serve;
      const mo = SERVES[kind];
      if (!s || !mo || mo === s.mo) return;
      s.was = s.mo; s.mo = mo; s.blend = 0;
    },
    /** Called with no toss running: the server settles into the serve stance. */
    awaitServe() {
      this.settle();
      if (st.serve && !st.serve.struck) startFade(0.2);
      if (st.dive) endDive();
      st.serve = null; st.swing = null;
      st.waiting = 1e-3; st.server = true; st.ritual = 0; st.bouncing = null;
    },
    splitStep() { if (!st.swing && !st.serve && !st.waiting && !st.dive) st.split = 0.42; },
    /** 'big', 'point' or, for the one who lost it, 'down'. A stroke still going on is finished first. */
    celebrateNow(kind) { st.wish = { kind, wait: 0 }; },
    /** The next point is being set up: whatever was felt about the last one is over. */
    settle() {
      if (st.celebrate) startFade(0.2);
      st.celebrate = null; st.wish = null;
    },
    /** The other one serves. */
    receive() {
      if (st.dive) endDive();
      st.server = false; st.waiting = 0;
    },
    /** Not yet: bouncing the ball begins from here again. */
    holdServe() { if (st.server && !st.serve) { st.waiting = 1e-3; st.ritual = 0; st.bouncing = null; } },
    slideNow() { if (!st.swing && !st.serve && !st.dive) st.slide = 0.5; },

    /** Advance by dt with the player at world (x, z) and the live ball, if any. */
    update(dt, x, z, ball) {
      if (dt <= 0) return;
      st.time += dt;
      st.thud = 0;
      st.maxSwivel = 32 * dt;
      const r = [x * flip, z * flip];
      if (!st.prev || Math.hypot(r[0] - st.prev[0], r[1] - st.prev[1]) > Math.max(0.6, 14 * dt)) {
        // first frame or a teleport between points
        st.root = r; st.prev = r; st.vel = [0, 0]; st.slow = [0, 0]; st.lean = [0, 0]; st.wish = null;
        st.dive = null;
        resetFeet();
      }
      const raw = [(r[0] - st.prev[0]) / dt, (r[1] - st.prev[1]) / dt];
      const kv = follow(0.03, dt);
      st.vel[0] += (raw[0] - st.vel[0]) * kv;
      st.vel[1] += (raw[1] - st.vel[1]) * kv;
      // change of speed, m/s in the last quarter of a second or so
      for (const i of [0, 1]) {
        st.slow[i] += (st.vel[i] - st.slow[i]) * follow(0.13, dt);
        const want = clamp((st.vel[i] - st.slow[i]) / 5, -1, 1);
        st.lean[i] += (want - st.lean[i]) * follow(0.05, dt);
      }
      st.prev = r;
      st.root = r;
      const speed = Math.hypot(st.vel[0], st.vel[1]);
      st.run += (smooth(0.5, 2.2, speed) - st.run) * follow(0.07, dt);
      st.tapped = false;
      if (speed > 1) {
        st.waiting = 0;
        st.bouncing = null;
        if (st.ritual > 0) st.ritual = RITUAL_BOUNCES * RITUAL_CYCLE + 1; // a walk with the ball in the hand
      } else if (st.server && !st.waiting && speed < 0.3 && !st.dive) st.waiting = 1e-3;
      // turn into the run; backpedal instead of turning round
      const h = Math.atan2(-st.vel[0], -st.vel[1]);
      const a = Math.abs(h);
      const turn = speed < 0.7 ? 0
        : a < 1.75 ? clamp(h, -1.2, 1.2) : Math.sign(h) * 1.2 * smooth(Math.PI - 0.15, 1.75, a);
      st.face += (turn - st.face) * follow(0.09, dt);

      trackBall(ball, dt);
      if (st.dive) {
        st.run = 0; st.face = 0; st.vel = [0, 0]; st.slow = [0, 0]; st.lean = [0, 0];
        st.touchdowns.length = 0;
        solve(composeDive(dt), dt);
        if (st.dive.t >= st.dive.tc + DIVE_END) endDive();
        return; // cheers and hanging heads wait until the player is up
      }
      if (st.split > 0) st.split = Math.max(0, st.split - dt);
      if (st.slide > 0) st.slide = Math.max(0, st.slide - dt);
      if (st.waiting > 0) st.waiting += dt;
      if (st.celebrate && (st.celebrate.t += dt) > (st.celebrate.kind === 'down' ? 2.1 : 1.7)) st.celebrate = null;
      if (st.wish) {
        const hit = st.swing && st.swing.struck ? st.swing.t - st.swing.tc : st.serve && st.serve.struck ? st.serve.t - st.serve.t0 : -1;
        const idle = !st.swing && !st.serve;
        if (idle || hit > FOLLOW_T || (st.swing && !st.swing.struck && st.swing.t > CONTACT_T + FOLLOW_T)) {
          if (!idle) { startFade(0.25); st.swing = null; st.serve = null; st.lunge = st.shift; }
          st.celebrate = { t: 0, kind: st.wish.kind };
          st.waiting = 0;
          st.wish = null;
        } else if ((st.wish.wait += dt) > 1.6) st.wish = null;
      }
      if (st.serve) updateServe(dt);
      if (st.swing) updateSwing(dt);
      updatePrep(dt);

      const frame = compose(dt);
      solve(frame, dt);
      trackTouchdowns(dt);
    },
  };
}
