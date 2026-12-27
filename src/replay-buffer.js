// Instant-replay ring buffer (immersion 04 §4.1). Records the lightweight
// render state 60 times per second of play, whatever the display's rate: ball
// (active + position + spin) and both players' court positions. They go into a
// flat Float32Array, so a notable point can be played back through the SAME
// render.setBall / render.setPlayer calls in slow motion.
// This is recorded-state playback, NOT re-simulation, so it can never diverge
// from the original point. 420 frames × 11 floats ≈ 18 KB.

const STRIDE = 11; // active, bx,by,bz, sx,sy,sz, p0x,p0z, p1x,p1z

export function createReplayBuffer(capacity = 420) { // ~7 s @ 60 fps
  const buf = new Float32Array(capacity * STRIDE);
  let head = 0;  // total frames ever written
  let count = 0; // frames currently held (≤ capacity)

  let now = new Float32Array(STRIDE); // state of this display frame ...
  let before = new Float32Array(STRIDE); // ... and of the one before
  let due = 0; // time (s) since the last row

  return {
    /** Call once per display frame, `dt` = the time played since the last call. */
    record(ball, p0, p1, dt) {
      [before, now] = [now, before];
      const sp = ball.spin || { x: 0, y: 0, z: 0 };
      now.set([
        ball.active ? 1 : 0, ball.pos.x, ball.pos.y, ball.pos.z, sp.x, sp.y, sp.z,
        p0.pos.x, p0.pos.z, p1.pos.x, p1.pos.z,
      ]);
      // the ball appears, vanishes or is put elsewhere: nothing to blend
      const cut = before[0] !== now[0] || Math.abs(now[3] - before[3]) > 5;
      due += dt;
      for (let left = due - 1 / 60; left >= 0; left -= 1 / 60) {
        const k = cut || dt <= 0 ? 1 : 1 - left / dt;
        const o = (head % capacity) * STRIDE;
        for (let i = 0; i < STRIDE; i++) buf[o + i] = before[i] + (now[i] - before[i]) * Math.max(0, k);
        buf[o] = now[0];
        head++;
        if (count < capacity) count++;
        due = left;
      }
    },
    frames() { return count; },
    // i in [0, count): 0 = oldest held frame, count-1 = most recent
    read(i) {
      const start = head - count;
      const idx = (((start + i) % capacity) + capacity) % capacity;
      const o = idx * STRIDE;
      return {
        active: buf[o] > 0.5,
        bx: buf[o + 1], by: buf[o + 2], bz: buf[o + 3],
        sx: buf[o + 4], sy: buf[o + 5], sz: buf[o + 6],
        p0x: buf[o + 7], p0z: buf[o + 8],
        p1x: buf[o + 9], p1z: buf[o + 10],
      };
    },
    clear() { head = 0; count = 0; due = 0; },
    // Copy the last `n` held frames into a standalone clip (array of rows) for
    // the highlight reel, so it survives later overwrites of the ring buffer.
    snapshot(n) {
      const k = Math.min(n, count);
      const out = [];
      for (let i = count - k; i < count; i++) out.push(this.read(i));
      return out;
    },
  };
}
