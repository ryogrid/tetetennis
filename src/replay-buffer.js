// Instant-replay recorder (immersion 04 §4.1). 60 times per second of play,
// whatever the display's rate, it notes what the picture shows: the ball, where
// both players stand and the pose of every bone, so a replay shows the very
// strokes that were played. Also what was heard, to be heard again.
// This is recorded-state playback, NOT re-simulation, so it can never diverge
// from the original point.

const RATE = 60; // rows per second
const CUT = 11; // offset: 1 = nothing may be blended with the row before
const HEAD = 12; // active, ball x y z, spin x y z, player 0 x z, player 1 x z, cut
const PER_BONE = 8; // position, quaternion, scale

/** Blends rows a and b (offsets into `buf`) into `out`; quaternions the short way round. */
function blend(out, buf, a, b, k, stride) {
  for (let i = 0; i < stride; i++) out[i] = buf[a + i] + (buf[b + i] - buf[a + i]) * k;
  out[0] = buf[b];
  out[CUT] = 0;
  for (let i = HEAD + 3; i < stride; i += PER_BONE) {
    let dot = 0;
    for (let j = 0; j < 4; j++) dot += buf[a + i + j] * buf[b + i + j];
    const s = dot < 0 ? -1 : 1;
    let n = 0;
    for (let j = 0; j < 4; j++) {
      const v = buf[a + i + j] * (1 - k) + buf[b + i + j] * s * k;
      out[i + j] = v;
      n += v * v;
    }
    n = Math.sqrt(n) || 1;
    for (let j = 0; j < 4; j++) out[i + j] /= n;
  }
}

/** A stretch of recorded play that outlives the ring buffer. */
function createClip(rows, stride, sounds) {
  const frames = rows.length / stride;
  const out = new Float32Array(stride);
  return {
    frames,
    /** What was heard: [{ at (row), name, args }], in order. */
    sounds,
    /** The state `t` rows into the clip, blended between two rows; valid until the next call. */
    at(t) {
      const i = Math.max(0, Math.min(frames - 1, Math.floor(t)));
      const j = Math.min(frames - 1, i + 1);
      if (rows[j * stride + CUT]) out.set(rows.subarray(i * stride, (i + 1) * stride));
      else blend(out, rows, i * stride, j * stride, Math.min(1, t - i), stride);
      return out;
    },
  };
}

export function createReplayBuffer(bones, capacity = 420) { // ~7 s
  const stride = HEAD + 2 * bones * PER_BONE;
  const buf = new Float32Array(capacity * stride);
  let head = 0; // rows ever written
  let count = 0; // rows currently held (<= capacity)
  let sounds = [];

  // this display frame and the one before
  const two = new Float32Array(2 * stride);
  const row = new Float32Array(stride);
  let now = 0;
  let due = 0; // time (s) since the last row

  function pose(o, player) {
    for (const b of player.bones) {
      two.set(b.p, o);
      two.set(b.q, o + 3);
      two[o + 7] = b.s;
      o += PER_BONE;
    }
  }

  return {
    stride,
    /** Call once per display frame, `dt` = the time played since the last call. */
    record(ball, p0, p1, dt) {
      const before = now;
      now = stride - now;
      const s = ball.spin || { x: 0, y: 0, z: 0 };
      two.set([
        ball.active ? 1 : 0, ball.pos.x, ball.pos.y, ball.pos.z, s.x, s.y, s.z,
        p0.pos.x, p0.pos.z, p1.pos.x, p1.pos.z, 0,
      ], now);
      pose(now + HEAD, p0);
      pose(now + HEAD + bones * PER_BONE, p1);
      // the ball appears, vanishes or is put elsewhere, the players are placed for
      // the next point: nothing to blend
      const moved = (i, speed) => Math.hypot(
        two[now + i] - two[before + i], two[now + i + 1] - two[before + i + 1],
      ) > 0.5 + speed * dt;
      const cut = two[before] !== two[now] || moved(2, 80) || moved(7, 14) || moved(9, 14);
      let first = cut;
      due += dt;
      for (let left = due - 1 / RATE; left >= 0; left -= 1 / RATE) {
        if (cut || dt <= 0) row.set(two.subarray(now, now + stride));
        else blend(row, two, before, now, Math.max(0, 1 - left / dt), stride);
        row[CUT] = first ? 1 : 0;
        first = false;
        buf.set(row, (head % capacity) * stride);
        head++;
        if (count < capacity) count++;
        due = left;
      }
    },
    /** Something was heard just now. */
    heard(name, args) {
      sounds.push({ at: head, name, args });
      if (sounds.length > 200) sounds = sounds.filter((e) => e.at > head - capacity);
    },
    frames() { return count; },
    /** Rows written since the start: a place in time to count from. */
    rows() { return head; },
    clear() { head = 0; count = 0; due = 0; sounds = []; },
    /** The last `n` rows as a clip of their own. */
    snapshot(n) {
      const k = Math.min(n, count);
      const rows = new Float32Array(k * stride);
      for (let i = 0; i < k; i++) {
        const o = ((head - k + i) % capacity) * stride;
        rows.set(buf.subarray(o, o + stride), i * stride);
      }
      const from = head - k;
      return createClip(rows, stride, sounds.filter((e) => e.at >= from).map((e) => ({ ...e, at: e.at - from })));
    },
  };
}
