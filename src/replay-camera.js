// The cameras of a replay, as on television. Most of a clip is seen from the stand behind the
// player's end, off to the side, with both players in the picture (the walls let a camera behind
// them see through); the stroke that won the point from beside the court, low, on that player.
// Each stands still on its tripod and turns with the play, slowly: a ball across the whole
// picture is quicker than any eye likes to follow.
import * as THREE from 'three';

const { atan2, hypot, max, min, sin, cos } = Math;
const { clamp, degToRad, radToDeg } = THREE.MathUtils;

const STAND = { x: 5, y: 4.2, z: 21, look: 1.0, fov: 36, turn: 0.5, lag: 2 };
// beside the court, and nearer to the net than the player by `ahead`
const COURTSIDE = { x: 6.9, y: 1.25, ahead: 4.2, look: 1.02, fov: 27, turn: 1.7, lag: 5 };
const HIT_Z = 3; // where on the court, among what sfxHit is told (audio.js)
const BEFORE = 42; // rows (1/60 s) of the second camera before the stroke ...
const AFTER = 40; // ... and after it

/** The row at which the winner of the point last hit the ball; -1 if the clip does not show it. */
function strokeOf(clip) {
  if (clip.winner === undefined) return -1;
  const end = clip.winner === 0 ? 1 : -1;
  const hit = clip.sounds.filter(({ name, args }) => name === 'sfxHit' && args[HIT_Z] * end > 0).pop();
  return hit ? hit.at : -1;
}

export function createReplayCamera(camera) {
  let shot = null; // { low, side, x, y, z, yaw, t }

  function place(low, row, winner) {
    const near = low ? row[7 + winner * 2] : row[7];
    // from the side the player is not on, for a clear view
    const side = near > 0 ? -1 : 1;
    const end = winner === 0 ? 1 : -1;
    shot = low
      ? { low, x: side * COURTSIDE.x, y: COURTSIDE.y, z: end * max(1.5, row[8 + winner * 2] * end - COURTSIDE.ahead), yaw: null, t: 0 }
      : { low, x: side * STAND.x, y: STAND.y, z: STAND.z, yaw: null, t: 0 };
  }

  return {
    /** The next clip begins with the first camera. */
    cut() { shot = null; },
    get yaw() { return shot ? shot.yaw : 0; },
    /** `row` of the clip at frame `at`, `dt` s after the last one. */
    aim(clip, at, row, dt) {
      const hit = strokeOf(clip);
      const low = hit >= 0 && at >= hit - BEFORE && at < hit + AFTER;
      if (!shot || shot.low !== low) place(low, row, clip.winner);
      const how = low ? COURTSIDE : STAND;
      shot.t += dt;
      const to = (x, z) => atan2(x - shot.x, shot.z - z);
      let yaw;
      if (low) yaw = to(row[7 + clip.winner * 2], row[8 + clip.winner * 2]);
      else {
        const players = (to(row[7], row[8]) + to(row[9], row[10])) / 2;
        yaw = players + 0.15 * (to(row[1], min(row[3], 14)) - players);
      }
      if (shot.yaw === null) shot.yaw = yaw;
      const gap = atan2(sin(yaw - shot.yaw), cos(yaw - shot.yaw));
      const most = how.turn * dt;
      shot.yaw += clamp(gap * min(1, dt * how.lag), -most, most);
      // a hand on the camera: never quite still
      const sway = low ? 0.0022 : 0.0009;
      const a = shot.yaw + sway * (sin(shot.t * 1.7) + 0.6 * sin(shot.t * 2.9 + 1));
      const b = sway * (sin(shot.t * 1.3 + 2) + 0.6 * sin(shot.t * 3.3));
      camera.position.set(shot.x, shot.y, shot.z);
      const far = low ? hypot(row[7 + clip.winner * 2] - shot.x, row[8 + clip.winner * 2] - shot.z) : 20;
      camera.lookAt(shot.x + sin(a) * far, how.look + b * far, shot.z - cos(a) * far);
      // a narrow picture opens up until the player, or both of them, still fit in
      const fov = max(how.fov, radToDeg(2 * Math.atan((low ? 0.24 : 0.42) / camera.aspect)));
      if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
    },
  };
}
