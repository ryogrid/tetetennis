// The live camera. Three views to choose from, and a cut to the winner of a point:
//   court  behind and above the player like a television camera, with a longer lens,
//          so that both players are large and the court keeps its depth (default)
//   high   bird's-eye view
//   eye    at the player's eyes; frames the serve apart (modes 'serve' and 'rally')
//   close  the winner, while the ball is dead
// Serving never tracks the toss; the toss is shown on a HUD gauge instead.
import * as THREE from 'three';

const { clamp, lerp } = THREE.MathUtils;
const { atan, atan2, exp, max, min, tan } = Math;
const RAD = Math.PI / 180;

// --- court view: [on a wide picture, on a phone held upright]
const COURT = {
  height: [6.0, 8.0], // m above the court
  back: [8.0, 7.6], // m behind the player
  feet: [0.82, 0.43], // where the player's feet are: 0 the middle of the picture, 1 its lower edge
  follow: [0.72, 0.85], // share of the player's sideways run that the camera makes too
  fov: 50, // degrees, upright; a narrow picture opens up until ...
  aside: 3.5, // ... this much (m) shows on both sides of the player
};
const WIDE = 1.2; // width / height from which a picture counts as wide ...
const NARROW = 0.6; // ... and up to which as upright
const TIGHTEN = 3; // degrees the lens closes in while a big point is played
const BACK_UP = 3.0; // m further back for a ball that comes down behind the player

// --- high view: pulled back far enough that ~1 m of ground behind the player shows
const HIGH_H = 9.5;
const HIGH_BACK = 7.5;
const HIGH_AHEAD = 16; // looks at a point this far down-court from the player
const HIGH_LOOK_X = 0.4; // fraction of the player's x carried into the look target

// --- eye level
const EYE_H = 1.62;
const EYE_BACK = 0.15; // eyes slightly behind the body position
const CAMERA_BACK = 2.5; // meters behind body: far enough to see the full player
const SERVICE_LINE = 6.40;
const EYE_FOV = 70; // also of the high view

// --- close-up of the winner: [aside, ahead, camera height, look height], m
const CLOSE = [
  [2.6, 3.4, 1.15, 1.25],
  [-3.2, 2.6, 1.5, 1.25],
  [3.4, 1.8, 0.7, 1.3],
  [-1.6, 4.2, 1.9, 1.15],
];
const CLOSE_FOV = 30;
const SIDE = 9.5; // the side stands begin at 10.1 m

const KICK_ANGLE = 0.022; // rad through the 70 degree lens; about 1 degree at most
const KICK_DUR = 0.2; // s

export function createCameraRig(camera, renderHost) {
  const pos = new THREE.Vector3(0, EYE_H, 12.5);
  const look = new THREE.Vector3(0, 0.9, -6);
  const wantPos = new THREE.Vector3();
  const wantLook = new THREE.Vector3();
  let serveLookX = 0;
  let current = '';
  let kick = 0; // recoil of the player's own hit: strength 0..1 ...
  let kickT = 1; // ... and the time since (s)
  let tension = 0; // 0..1, how much hangs on this point
  let tight = 0; // how far the lens has closed in for it
  let backUp = 0; // m
  let calm = false; // reduced motion
  let close = { side: 0, shot: -1, t: 0 };

  function setLens(fov) {
    if (Math.abs(camera.fov - fov) < 0.01) return;
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }

  /** Behind and above the player. The gaze follows from the place, so a run never swings it. */
  function courtView(dt, player, landing) {
    const narrow = clamp((WIDE - camera.aspect) / (WIDE - NARROW), 0, 1);
    const pick = ([wide, upright]) => lerp(wide, upright, narrow);
    // a ball over the player's head: give way before the player has to run back
    const behind = landing && landing.z > player.pos.z + 1 ? BACK_UP : 0;
    backUp += (behind - backUp) * (1 - exp(-dt / 0.18));
    tight += ((calm ? 0 : tension) - tight) * (1 - exp(-dt / 1.5));
    const h = pick(COURT.height) + backUp * 0.35;
    const back = pick(COURT.back) + backUp;
    const range = Math.hypot(h, back);
    const half = max(tan((COURT.fov - TIGHTEN * tight) * RAD / 2), COURT.aside / range / camera.aspect);
    const down = atan2(h, pick(COURT.back)) - atan(half * pick(COURT.feet));
    wantPos.set(player.pos.x * pick(COURT.follow), h, player.pos.z + back);
    const drop = tan(down);
    return { lens: atan(half) / RAD * 2, aim: () => look.set(pos.x, pos.y - 20 * drop, pos.z - 20) };
  }

  function highView(player) {
    wantPos.set(player.pos.x, HIGH_H, player.pos.z + HIGH_BACK);
    wantLook.set(player.pos.x * HIGH_LOOK_X, 0, player.pos.z - HIGH_AHEAD);
  }

  // All look targets are relative to the eye: the player strafes facing forward,
  // their own movement never rotates the view.
  function eyeView(mode, player, ball) {
    const x = player.pos.x;
    const z = player.pos.z + CAMERA_BACK;
    wantPos.set(x, EYE_H, z);
    if (mode === 'serve') {
      wantLook.set(x + (serveLookX - x) * 0.2, 1.0, -SERVICE_LINE + (CAMERA_BACK - EYE_BACK));
    } else if (ball && ball.active) { // a tiny offset (<= ~6 deg) towards the ball
      wantLook.set(x + clamp((ball.pos.x - x) * 0.25, -1.2, 1.2), 0.9, z - 12);
    } else wantLook.set(x, 0.9, z - 12);
  }

  /** In front of the winner, drifting a little closer. Leaves the live view's own state alone. */
  function closeUp(dt, cut) {
    const p = renderHost.getPlayer(close.side);
    if (cut) {
      close.shot = (close.shot + 1 + Math.floor(Math.random() * (CLOSE.length - 1))) % CLOSE.length;
      close.t = 0;
    }
    close.t += dt;
    const [aside, ahead, h, at] = CLOSE[close.shot];
    const s = close.side === 0 ? -1 : 1; // the way the player faces
    const near = min(ahead, Math.abs(p.pos.z) - 0.8); // stay on this side of the net
    const drift = calm ? 0 : 0.06 * close.t;
    const x = clamp(p.pos.x + aside * (1 - drift), -SIDE, SIDE);
    camera.position.set(x, h, p.pos.z + s * near * (1 - drift));
    camera.lookAt(p.pos.x, at, p.pos.z);
    // an upright picture shows as much of the player across, not less
    setLens(atan(max(tan(CLOSE_FOV * RAD / 2), 0.16 / camera.aspect)) / RAD * 2);
  }

  return {
    // x of the target service box center; set when players are placed
    setServeLookX(x) { serveLookX = x; },
    getMode() { return current; },
    /** The jolt of a hit, strength 0..1. */
    kick(strength) { kick = strength; kickT = 0; },
    setTension(v) { tension = clamp(v || 0, 0, 1); },
    setReducedMotion(on) { calm = !!on; },
    /** Whose close-up comes next: 0 = human, 1 = CPU. */
    setCloseUp(side) { close = { ...close, side }; },
    /** The next frame starts from where the view wants to be, without a glide. */
    cut() { current = ''; },

    update(dt, mode) {
      const cut = mode !== current && (current === '' || current === 'close' || mode === 'close');
      current = mode;
      if (mode === 'close') { closeUp(dt, cut); return; }
      const player = renderHost.getPlayer(0); // human (side 0, +z)
      let lens = EYE_FOV;
      let aim = null;
      if (mode === 'court') {
        ({ lens, aim } = courtView(cut ? 10 : dt, player, renderHost.getLanding()));
      } else if (mode === 'high') highView(player);
      else eyeView(mode, player, renderHost.getBall());
      // position follows tightly (lag here feels swimmy); gaze is softer
      const go = cut ? 10 : dt;
      pos.lerp(wantPos, 1 - Math.pow(0.000001, go));
      if (aim) aim();
      else look.lerp(wantLook, 1 - Math.pow(0.0005, go));
      setLens(lens);
      camera.position.copy(pos);
      camera.lookAt(look);
      if (kickT < KICK_DUR) { // up at once, then settling; as strong through any lens
        kickT += dt;
        const u = min(1, kickT / KICK_DUR);
        const angle = KICK_ANGLE * tan(lens * RAD / 2) / tan(EYE_FOV * RAD / 2);
        camera.rotateX(angle * kick * Math.sin(Math.PI * Math.sqrt(u)) * (1 - u));
      }
    },
    snap(mode) {
      current = '';
      this.update(1e-3, mode);
    },
  };
}
