// Keeps the frame rate up on weak devices. The picture starts at full quality; if
// frames keep taking too long, it steps down: first simple spectators and a
// slightly lower resolution, then lower resolutions. If even the last step is
// still slow, it settles for the best picture that was about as fast as any, so a
// display capped at 30 Hz or a busy CPU does not cost quality for nothing.
export const LEVELS = [
  { pixelRatio: 2, crowd: 0 },
  { pixelRatio: 1.5, crowd: 1 },
  { pixelRatio: 1, crowd: 1 },
  { pixelRatio: 0.75, crowd: 1 },
];
const SLOW = 1 / 45;     // s per frame: slower than this is worth a step
const WINDOW = 90;       // frames per measurement
const SETTLE = 45;       // frames ignored after a change (shaders, new buffers)
const CLOSE = 1.08;      // frame times this close count as equally fast

/** apply(level) is called with one of LEVELS whenever the quality changes. */
export function createQuality(apply, deviceRatio) {
  // levels that would not change anything on this display are left out
  const steps = LEVELS.filter((l, i) => i === 0 || l.pixelRatio < deviceRatio || l.crowd !== LEVELS[i - 1].crowd);
  let mode = 'auto';
  let level = 0;
  let seen = []; // frame time measured at each level
  let settled = false;
  let skip = SETTLE * 2;
  let times = [];

  const set = (i) => {
    level = i;
    skip = SETTLE;
    times = [];
    apply(steps[i]);
  };
  return {
    get level() { return level; },
    /** 'auto' adapts, 'high' and 'low' stay put. */
    setMode(m) {
      mode = m;
      seen = [];
      settled = false;
      set(m === 'low' ? steps.length - 1 - (steps[steps.length - 1].pixelRatio < 1 ? 1 : 0) : 0);
    },
    /** Something else than the match was on screen: measure anew. */
    restart() { skip = SETTLE; times = []; },
    /** Feed the real time since the last frame (s) while a match is on screen. */
    frame(dt) {
      if (mode !== 'auto' || settled || dt > 0.25) return; // > 0.25: the tab was away
      if (skip > 0) { skip--; return; }
      times.push(dt);
      if (times.length < WINDOW) return;
      const median = times.sort((a, b) => a - b)[WINDOW >> 1];
      times = [];
      seen[level] = median;
      if (median <= SLOW) return;
      if (level + 1 < steps.length) { set(level + 1); return; }
      settled = true;
      const best = Math.min(...Object.values(seen));
      const pick = seen.findIndex((t) => t !== undefined && t <= best * CLOSE);
      if (pick !== level) set(pick);
    },
  };
}
