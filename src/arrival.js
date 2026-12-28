// The first match of a visit begins high in a corner of the stadium and comes down
// to the place behind the player, without a cut. The match waits meanwhile.
import * as THREE from 'three';

const LASTS = 3.5; // s
const FROM = { x: 8.6, y: 8.7, z: 4, look: [-6.5, 2.2, -17], fov: 58 }; // inside the stands

export function createArrival(camera) {
  let t = LASTS;
  const pos = new THREE.Vector3();
  const gaze = new THREE.Quaternion();
  let lens = 0; // what the live view asked for
  return {
    get on() { return t < LASTS; },
    start() { t = 0; },
    stop() { t = LASTS; },
    /** Call after the live camera has been set for this frame; pulls it towards the corner. */
    aim(dt) {
      if (t >= LASTS) return;
      t += dt;
      const u = Math.min(1, t / LASTS);
      const k = u * u * u * (u * (u * 6 - 15) + 10); // rests at both ends
      pos.copy(camera.position);
      gaze.copy(camera.quaternion);
      camera.position.set(FROM.x, FROM.y, FROM.z);
      camera.lookAt(...FROM.look);
      camera.position.lerp(pos, k);
      // a little outwards on the way, so that it swings round the player's end
      camera.position.x += Math.sin(Math.PI * k) * 0.8;
      camera.quaternion.slerp(gaze, k);
      const fov = THREE.MathUtils.lerp(Math.max(FROM.fov, camera.fov), camera.fov, k);
      lens = camera.fov;
      camera.fov = fov;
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
