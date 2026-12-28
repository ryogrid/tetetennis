// Plays online matches between two copies of the game in one process, over a simulated
// network, and checks that both sides see the same match (design_docs/online-match.md).
//   node scripts/online-check.mjs [seeds per network]
// Needs the compiled logic (npm run logic:build). All times are simulated.
import { fileURLToPath } from 'node:url';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLink } from '../src/net/link.js';
import { makeHost } from './autotune/host-mock.mjs';

const GAME = fileURLToPath(new URL('../_build/js/release/build/logic/game/game.js', import.meta.url));
const SEEDS = Number(process.argv[2] || 3);
const LIMIT = 40 * 60; // simulated seconds for one match

// one-way delay and its spread in ms, share of lost packets
const DIRECT = { near: [10, 4, 0.005], far: [70, 25, 0.03], bad: [120, 60, 0.1] };
const RELAY = [140, 50];
// events: [at second, what, until second]
const NETWORKS = {
  near: { direct: DIRECT.near },
  far: { direct: DIRECT.far },
  bad: { direct: DIRECT.bad },
  relay: { direct: null },
  'direct line lost': { direct: DIRECT.near, cut: [[30, 60], [90, 1e9]] },
  'all lines down for a while': { direct: DIRECT.near, cut: [[40, 55]], dead: [[40, 55], [100, 104]] },
  'pauses': { direct: DIRECT.far, pause: [[0, 25, 30], [1, 60.4, 66]] },
  'slow computer': { direct: DIRECT.near, fps: [60, 24] },
};

const dir = mkdtempSync(join(tmpdir(), 'online-'));
let copies = 0;
/** A copy of the logic layer with a state of its own. */
async function freshLogic() {
  const file = join(dir, `game${copies++}.mjs`);
  copyFileSync(GAME, file);
  return import(file);
}

function makeRandom(seed) {
  let r = seed * 7919 + 13;
  return () => { r = (r * 9301 + 49297) % 233280; return r / 233280; };
}
const inside = (list, t) => (list || []).some(([a, b]) => t >= a && t < b);

/** One side: the game, a player who is no better than a person, and what the screen showed. */
async function makeSide(i, seed, net, sendDirect, sendRelay, clock) {
  const logic = await freshLogic();
  const rnd = makeRandom(seed * 2 + i);
  const s = {
    logic, now: 0, results: null, score: '', broken: false, notes: [], jumps: [], gaps: [], trails: 0,
    ball: null, me: [0, 12], foe: [0, -12], key: '', held: '', until: 0, mx: 0, mz: 0, stamp: 0, press: new Set(),
  };
  const say = {
    setBall: (on, x, y, z) => { s.was = s.ball; s.ball = on ? [x, y, z] : null; },
    showTrail: (list) => { if (Array.isArray(list) && list.length) s.trails++; },
    setPlayer: (side, x, z) => { if (side === 0) s.me = [x, z]; else s.foe = [x, z]; },
  };
  const host = makeHost({});
  host.render = new Proxy({}, { get: (_, k) => say[k] || (() => 0) });
  host.audio = new Proxy({}, { get: (_, k) => (k === 'sfxHit' ? (speed, shot) => {
    s.stamp = s.now;
    // a shot of the other side: how far did the ball jump, and was the player near it?
    if (shot !== 'serve' && s.hitting === false) s.fresh = s.ball;
  } : () => 0) });
  host.ui = new Proxy({}, { get: (_, k) => (k === 'showResults' ? (w, l, g, won, d, stats) => { 
      s.results = { games: g, won, stats };
      s.points = JSON.parse(s.logic.getMatchStats()).points;
    }
    : k === 'updateScore' ? (games, points) => { s.score = `${games} ${points}`; } : () => 0) });
  host.input = {
    moveX: () => s.mx, moveZ: () => s.mz, shotKey: () => s.key, shotHeld: () => s.held,
    wasPressed: (c) => s.press.has(c), isDown: () => false,
    touchStroke: () => 'topspin', touchServe: () => 'topspin', haptic: () => {},
  };
  host.loadAssist = () => (i ? 'on' : 'off');
  host.online = {
    open() {}, leave() { s.left = true; }, broken() { s.broken = true; },
    note(t) { s.notes.push(t); }, rtt: () => s.link.rtt() + 0.02,
    send(kind, text, data) { if (kind === 'place') s.link.place(data); else s.link.send(kind, text, data); },
  };
  s.link = createLink({
    now: clock, direct: sendDirect, relay: sendRelay,
    onMessage: (kind, text, data) => {
      if (kind === 'shot') {
        const at = [-data[2], data[3], -data[4]];
        if (s.ball) s.jumps.push(Math.hypot(at[0] - s.ball[0], at[1] - s.ball[1], at[2] - s.ball[2]));
        s.gaps.push(Math.hypot(at[0] - s.foe[0], at[2] - s.foe[1]));
      }
      logic.onlineMessage(kind, text, data);
    },
  });
  logic.init(host, seed * 100 + i);
  logic.menuCmd('play', 0, 0);
  logic.menuCmd('set', 0, 2);
  logic.menuCmd('go', 0, 0);

  let err = 0;
  let want = 0.2;
  let seen = -1;
  s.think = () => {
    const t = s.now;
    s.key = '';
    if (s.held && t >= s.until) s.held = '';
    if (rnd() < 0.02) s.key = 'topspin'; // serves, and goes on after a point
    s.mx = 0; s.mz = 0;
    if (!s.ball || !s.was) return;
    const v = s.ball.map((c, k) => (c - s.was[k]) * s.fps);
    if (v[2] > 2) { // it comes
      if (seen !== s.stamp) { seen = s.stamp; err = (rnd() - 0.5) * 1.8; want = 0.1 + rnd() * 0.3; }
      if (t - s.stamp < 0.25) return;
      const left = Math.max(0, (s.me[1] - 0.3 - s.ball[2]) / v[2]);
      const x = s.ball[0] + v[0] * left + err;
      const gx = x + (x > s.me[0] ? -0.65 : 0.65) - s.me[0];
      if (Math.abs(gx) > 0.25) s.mx = Math.sign(gx);
      if (!s.held && left > 0 && left < 0.17 + want && Math.abs(gx) < 3) {
        s.held = ['topspin', 'flat', 'slice', 'lob', 'drop'][(rnd() * 5) | 0];
        s.until = t + want - 0.02;
      }
      if (s.held && left < 0.2) s.mx = Math.sign(rnd() - 0.5); // aims
    } else {
      if (Math.abs(s.me[0]) > 0.4) s.mx = -Math.sign(s.me[0]);
      if (Math.abs(12 - s.me[1]) > 0.4) s.mz = Math.sign(12 - s.me[1]);
    }
  };
  return s;
}

const STEP = 1 / 240;
const quiet = { pulse() {}, receive() {}, send() {}, place() {}, isDown: () => false, rtt: () => 0 };

async function playMatch(name, net, seed) {
  const rnd = makeRandom(seed + 500);
  const fps = net.fps || [60, 60];
  let now = 0;
  const flying = []; // { at, to, text, way }
  const boxes = [{ text: '', sent: 0, seen: 0 }, { text: '', sent: 0, seen: 0 }];
  const count = { direct: 0, relay: 0 };
  const line = (from) => ({
    direct(text) {
      if (!net.direct || now < 1) return false;
      count.direct++;
      const [delay, spread, loss] = net.direct;
      if (!inside(net.cut, now) && rnd() >= loss) {
        flying.push({ at: now + (delay + rnd() * spread) / 1000, to: 1 - from, text, way: 'direct' });
      }
      return true;
    },
    relay(text) {
      count.relay++;
      const box = boxes[1 - from];
      // the relay keeps the order and shows only the last state; it delivers late, not never
      let at = now + (RELAY[0] + rnd() * RELAY[1]) / 1000;
      for (const [a, b] of net.dead || []) if (at >= a && at < b) at = b + rnd() * 0.3;
      at = Math.max(at, box.sent);
      box.sent = at;
      flying.push({ at, to: 1 - from, text, way: 'relay' });
    },
  });
  const sides = [];
  for (const i of [0, 1]) {
    const l = line(i);
    const s = await makeSide(i, seed, net, l.direct, l.relay, () => now * 1000 + i * 12345);
    s.fps = fps[i];
    s.link.send('hello', '', [1]);
    sides.push(s);
  }
  // meet, then start as src/net/online.js does
  let started = false;
  const problems = [];
  let down = 0;
  const next = [0, 0.004];
  const acc = [0, 0];
  let nextPulse = 0;
  let ended = 0;
  let quit = false;
  const again = [false, false];
  while (now < LIMIT) {
    now += STEP;
    for (let k = flying.length - 1; k >= 0; k--) {
      if (flying[k].at <= now) {
        const f = flying.splice(k, 1)[0];
        sides[f.to].link.receive(f.text, f.way);
      }
    }
    if (now >= nextPulse) {
      nextPulse += 0.025;
      for (const s of sides) {
        s.link.pulse();
        const d = s.link.isDown();
        if (started && d !== !!s.down) { s.down = d; s.logic.onlineHold(d); if (d) down++; }
      }
    }
    if (!started && now > 2) {
      started = true;
      sides[0].logic.onlineStart(seed % 2 === 0, 2, true);
      sides[1].logic.onlineStart(seed % 2 !== 0, 2, false);
    }
    if (!started) continue;
    for (const i of [0, 1]) {
      if (now < next[i]) continue;
      next[i] += 1 / fps[i];
      const s = sides[i];
      s.now = now;
      s.think();
      for (const [who, a, b] of net.pause || []) {
        const edge = (t) => now >= t && now - 1 / fps[i] < t;
        if (who === i && (edge(a) || edge(b))) s.press.add('Escape');
      }
      s.logic.handleInput();
      s.press.clear();
      acc[i] += 1 / fps[i];
      while (acc[i] >= STEP - 1e-9) { s.logic.fixedUpdate(STEP); acc[i] -= STEP; }
      s.logic.setBlend(0);
      s.logic.frameUpdate(1 / fps[i]);
    }
    if (sides[0].results && sides[1].results) {
      // the first one of each network goes on with a rematch, wanted by one side a little later
      if (seed !== 1) break;
      ended = ended || now;
    }
    if (seed === 2 && !quit && sides.some((s) => s.results)) {
      // one side leaves at the sight of the result, before the other one has seen it
      quit = true;
      for (const s of sides) if (!s.results) { s.logic.onlineOver(); s.link = quiet; }
    }
    if (ended) {
      if (now > ended + 25) break;
      for (const i of [0, 1]) if (!again[i] && now > ended + 2 + i) { again[i] = true; sides[i].press.add('KeyR'); }
    }
    if (sides.some((s) => s.broken || s.left)) break;
  }
  const [a, b] = sides;
  if (ended) {
    // the rematch: the same points on both sides, and the other one opens it
    const [ra, rb] = sides.map((s) => JSON.parse(s.logic.getMatchStats()).points);
    const n = Math.min(ra.length, rb.length);
    if (!n) problems.push('no point in the rematch');
    for (let k = 0; k < n; k++) {
      if (ra[k].winner === rb[k].winner) problems.push(`rematch, point ${k + 1}: two winners`);
      if (ra[k].server === a.points[0].server) problems.push('rematch opened by the same side');
    }
  }
  if (!a.results || !b.results) problems.push(`not finished after ${now.toFixed(0)} s (${a.score} | ${b.score})`);
  if (!a.trails || !b.trails) problems.push('no path of the ball was shown');
  if (a.broken || b.broken) problems.push('the sides did not agree on the score');
  if (a.results && b.results) {
    if (a.results.won === b.results.won || a.results.games !== b.results.games) {
      problems.push(`different results ${JSON.stringify([a.results, b.results])}`);
    }
    // the statistics, but for the metres run, are the same with the columns changed
    const [sa, sb] = [a, b].map((s) => s.results.stats.split(';').map((r) => r.split('\t')));
    sa.forEach(([label, mine, foe], k) => {
      if (/run/i.test(label)) return;
      const [, mine2, foe2] = sb[k];
      if (foe === '-' ? mine !== mine2 : mine !== foe2 || foe !== mine2) {
        problems.push(`${label}: ${mine}/${foe} and ${mine2}/${foe2}`);
      }
    });
    const [pa, pb] = [a.points, b.points];
    if (pa.length !== pb.length) problems.push(`${pa.length} and ${pb.length} points`);
    pa.forEach((p, k) => {
      const q = pb[k];
      if (!q || p.winner === q.winner || p.server === q.server || p.rally_shots !== q.rally_shots
        || p.end_kind !== q.end_kind || p.serve_number !== q.serve_number) {
        problems.push(`point ${k + 1}: ${JSON.stringify(p)} and ${JSON.stringify(q)}`);
      }
    });
  }
  const mid = (list, q) => { const l = [...list].sort((x, y) => x - y); return l.length ? l[Math.floor((l.length - 1) * q)] : 0; };
  const jumps = [...a.jumps, ...b.jumps];
  const gaps = [...a.gaps, ...b.gaps];
  return {
    problems,
    text: `${name}: ${(a.points || []).length} points, ${jumps.length} answers in ${(now / 60).toFixed(1)} min`
      + `, ball jumps ${mid(jumps, 0.5).toFixed(2)}/${mid(jumps, 0.9).toFixed(2)} m, player to ball ${mid(gaps, 0.5).toFixed(2)}/${mid(gaps, 0.9).toFixed(2)} m`
      + `, rtt ${(a.link.rtt() * 1000).toFixed(0)} ms, relay packets ${count.relay}, stops ${down}`,
  };
}

let failed = 0;
try {
  for (const [name, net] of Object.entries(NETWORKS)) {
    if (process.argv[3] && !name.includes(process.argv[3])) continue;
    for (let seed = 1; seed <= SEEDS; seed++) {
      const { problems, text } = await playMatch(name, net, seed);
      console.log(`${problems.length ? 'FAIL' : 'ok  '} ${text}`);
      for (const p of problems.slice(0, 5)) console.log(`     ${p}`);
      if (problems.length) failed++;
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log('all online checks passed');
