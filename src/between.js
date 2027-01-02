// Between two points the camera comes down from its place and round towards the player who won
// the last one, the way a television picture drifts once the ball is dead. It never gets there:
// the next point is set up first, and that one is seen from the usual place from its first
// frame. Nothing of this while a ball is in play.
import * as THREE from 'three';

const AFTER = 0.45; // s that the picture stays where it was: the call is being read
const LASTS = 2.9; // s from there to the end of the path
// where the path ends: beside and behind the player at this end, or over the net to the other
const NEAR = { side: 4.4, y: 2.1, back: 6.4, look: 1.15, ahead: 3, fov: 40 };
const FAR = { side: 3.2, y: 3.4, z: 9.5, look: 1.2, fov: 27 };

export function createBetween(camera) {
  let t = -1; // s since the ball was dead; < 0 = off
  let winner = 0;
  let side = 1;
  let lens = 0; // what the live view asked for
  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const gaze = new THREE.Quaternion();
  return {
    start(who) { t = 0; winner = who; side = 0; },
    stop() { t = -1; },
    /** Call after the live camera has been set for this frame; `player`: { pos } of the winner. */
    aim(dt, player) {
      if (t < 0 || !player) return;
      t += dt;
      const u = Math.min(1, Math.max(0, t - AFTER) / LASTS);
      if (u <= 0) return;
      const { x, z } = player.pos;
      if (!side) side = x > camera.position.x ? -1 : 1;
      const k = u * u * (3 - 2 * u);
      from.copy(camera.position);
      gaze.copy(camera.quaternion);
      const end = winner === 0 ? NEAR : FAR;
      if (winner === 0) to.set(x + side * NEAR.side, NEAR.y, Math.min(z + NEAR.back, 18));
      else to.set(x * 0.5 + side * FAR.side, FAR.y, FAR.z);
      camera.position.copy(to);
      camera.lookAt(x, end.look, winner === 0 ? z - NEAR.ahead : z);
      camera.position.lerp(from, 1 - k);
      camera.quaternion.slerp(gaze, 1 - k);
      lens = camera.fov;
      const wide = Math.max(end.fov, Math.min(lens, end.fov * Math.max(1, 1.2 / camera.aspect)));
      camera.fov = THREE.MathUtils.lerp(lens, wide, k);
      camera.updateProjectionMatrix();
    },
    /** The lens the live view asked for, to be put back before it is asked again. */
    release() {
      if (!lens) return;
      camera.fov = lens;
      camera.updateProjectionMatrix();
      lens = 0;
    },
  };
}
