// host.render: owns the Three.js scene contents (court, two player rigs, ball
// + markers) and implements the render contract the MoonBit logic drives.
// Also stores the latest per-side player pos/vel and the ball pos/active so the
// camera rig can read them (createCameraRig(camera, renderHost)).
import * as THREE from 'three';
import { buildCourt } from './court.js';
import { createBallEntity } from './entities/ball.js';
import { createHitEffect } from './entities/hit-effect.js';
import { createPlayerRig } from './entities/player.js';
import { CHARACTERS, SHIRTS, reachRadius, serveContactHeight } from './characters.js';

const ONLY_SURFACE_ID = 'hard';
const ONLY_CHARACTER_INDEX = 4;
const [MY_SHIRT, CPU_SHIRT] = SHIRTS.map((c) => parseInt(c.slice(1), 16));
const REACH_IDLE = 0x3988ff; // blue
const REACH_HOT = 0xff50a0;  // pink (ball in range)

// `onFall(side)`: a diving player has come down on the court.
export function createRenderHost(scene, audio = null, onFall = () => {}) {
  let court = null;
  let ball = null;
  let hitEffect = null;
  let reducedMotion = false;
  let crowdDetail = 0;
  let landing = null; // where the ball in play will come down
  const players = [null, null]; // [human(side 0), cpu(side 1)]
  let surfaceId = 'hard';

  // footstep/landing/slide SFX bookkeeping per side (immersion 03 §3.4)
  const lastPos = [null, null];
  const lastSpeed = [0, 0];
  const stepVel = [{ x: 0, z: 0 }, { x: 0, z: 0 }]; // velocity at the last step
  const slideCd = [0, 0];

  // open-court highlight: a translucent patch on the CPU's vacated side
  const openCourt = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, 4.2),
    new THREE.MeshBasicMaterial({ toneMapped: false,
      color: 0x50e678, transparent: true, opacity: 0.16, depthWrite: false,
    }),
  );
  openCourt.rotation.x = -Math.PI / 2;
  openCourt.position.y = 0.02;
  openCourt.visible = false;
  scene.add(openCourt);

  function startMatch(sid, pIdx, cIdx, leftHanded, foeLeftHanded) {
    teardownMatch();
    surfaceId = ONLY_SURFACE_ID;
    court = buildCourt(surfaceId);
    court.userData.crowd.setCalm(reducedMotion);
    court.userData.crowd.setDetail(crowdDetail);
    scene.add(court);

    const pChar = CHARACTERS[ONLY_CHARACTER_INDEX] || CHARACTERS[0];
    const cChar = CHARACTERS[ONLY_CHARACTER_INDEX] || CHARACTERS[0];
    players[0] = createPlayerRig({
      side: 0,
      color: MY_SHIRT,
      reach: reachRadius(pChar.stats.REA),
      leftHanded,
      serveContactHeight: serveContactHeight(pChar.stats.REA),
      scene,
    });
    players[1] = createPlayerRig({
      side: 1,
      color: CPU_SHIRT,
      reach: reachRadius(cChar.stats.REA),
      leftHanded: foeLeftHanded,
      serveContactHeight: serveContactHeight(cChar.stats.REA),
      scene,
    });
    for (const p of players) p.setDetail(crowdDetail);
    ball = createBallEntity(scene);
    hitEffect = createHitEffect(scene);
    hitEffect.setReducedMotion(reducedMotion);
  }

  function teardownMatch() {
    openCourt.visible = false;
    if (court) {
      scene.remove(court);
      // dispose court geometry/materials/textures (incl. the crowd) so a
      // rematch's buildCourt() doesn't leak GPU resources.
      court.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          for (const mtl of Array.isArray(o.material) ? o.material : [o.material]) {
            if (mtl.map) mtl.map.dispose();
            mtl.dispose();
          }
        }
      });
      court.userData.crowd.dispose();
      for (const t of court.userData.textures) t.dispose();
      court = null;
    }
    for (let i = 0; i < players.length; i++) {
      if (players[i]) { players[i].dispose(); players[i] = null; }
    }
    if (ball) { ball.dispose(); ball = null; }
    if (hitEffect) { hitEffect.dispose(); hitEffect = null; }
  }

  return {
    startMatch,
    teardownMatch,

    setBall(active, px, py, pz, sx, sy, sz) {
      if (ball) ball.setBall(active, px, py, pz, sx, sy, sz);
    },
    showLanding(x, z) { landing = { x, z }; if (ball) ball.showLanding(x, z); },
    hideLanding() { landing = null; if (ball) ball.hideLanding(); },
    setSweet(show, x, y, z, cdShow, cdFrac, cdGood) {
      if (ball) ball.setSweet(show, x, y, z, cdShow, cdFrac, cdGood);
    },
    showTrail(arr, idealIdx, idealIdx2) { if (ball) ball.showTrail(arr, idealIdx, idealIdx2); },
    hideTrail() { if (ball) ball.hideTrail(); },
    // burst where the human's racket met the ball; index 0..1 = shot quality
    hitFx(x, y, z, index) { if (hitEffect) hitEffect.show(x, y, z, index); },
    setReducedMotion(on) {
      reducedMotion = !!on;
      if (hitEffect) hitEffect.setReducedMotion(reducedMotion);
      if (court) court.userData.crowd.setCalm(reducedMotion);
    },
    // the stands applaud what audio lets you hear
    clapAlong() { if (court) court.userData.crowd.clapAlong(); },
    hushCrowd() { if (court) court.userData.crowd.hush(); },
    crowdReact(kind) {
      if (court && kind !== 'groan') court.userData.crowd.cheer(kind === 'cheer' ? 3 : 1.6);
    },
    // 0 = full, 1 = simple spectators and thinner hair (see quality.js)
    setCrowdDetail(level) {
      crowdDetail = level;
      for (const p of players) if (p) p.setDetail(level);
      if (court) court.userData.crowd.setDetail(level);
    },
    // ball into a wall: which way back to the court follows from where it is
    wallFx(x, y, z, speed) {
      if (!ball) return;
      const end = Math.abs(z) > 18.6;
      ball.wallFx(x, y, z, end ? 0 : -Math.sign(x), end ? -Math.sign(z) : 0, speed);
    },
    fitBall(camera, viewHeight) { if (ball) ball.fitTo(camera, viewHeight); },
    bounceFx(x, z, speed, surface) { if (ball) ball.bounceFx(x, z, speed, surface); },

    setPlayer(side, x, z, vx, vz) {
      const p = players[side];
      if (p) p.setPlayer(x, z, vx, vz);
    },
    startSwing(side, type, fh, motion) {
      const p = players[side];
      if (p) p.startSwing(type, fh, motion);
      // the receiver split-steps in anticipation of this contact
      const other = players[side ^ 1];
      if (other) other.splitStep();
    },
    serveAnim(side, on, kind) {
      const p = players[side];
      if (p) p.serveAnim(on, kind);
      const other = players[side ^ 1];
      if (other && !on) other.receive();
    },
    dive(side, dx, dz, x, y, z, t) {
      const p = players[side];
      if (p) p.startDive(dx, dz, x, y, z, t);
    },
    // the server waits before beginning to bounce the ball
    holdServe() { for (const p of players) if (p) p.holdServe(); },
    setDiveCue(level) { if (players[0]) players[0].setDiveCue(level); },
    serveStruck(side, kind) {
      const p = players[side];
      if (p) p.serveStruck(kind);
    },
    celebrate(side, kind) {
      const p = players[side];
      if (p && p.celebrate) p.celebrate(kind);
    },
    // both players are done with the last point
    settle() { for (const p of players) if (p) p.settle(); },
    setReachColor(inReach, extra) {
      if (players[0]) players[0].setReachZoneColor(inReach ? REACH_HOT : REACH_IDLE, extra);
    },
    // charge aura on the human rig; frac in [0,1] scales its size/intensity.
    setAura(frac) { if (players[0]) players[0].setAura(frac); },
    hideAura() { if (players[0]) players[0].hideAura(); },
    // dim the human rig to translucent (eye-level camera) so the ball stays
    // visible through it; opaque again in the other views.
    setHumanTransparent(on) {
      if (players[0]) players[0].setTransparent(on);
    },
    setOpenCourt(show, x, z) {
      openCourt.visible = !!show;
      if (show) { openCourt.position.x = x; openCourt.position.z = z; }
    },

    // A television picture (a replay) shows no playing aids. Only while
    // the ball is dead: the logic sends its markers anew with the next stroke. (immersion 04 §4.1)
    setCinematic(on) {
      if (players[0]) players[0].setAids(!on);
      if (!on) return;
      if (players[0]) players[0].setTransparent(false);
      if (ball) {
        ball.hideLanding();
        ball.hideTrail();
        ball.setSweet(false, 0, 0, 0, false, 0, false);
      }
      openCourt.visible = false;
    },

    // One moment of a replay (see replay-buffer.js) and the time since the last one.
    playRow(row, dt) {
      if (!ball) return;
      ball.setBall(row[0] > 0.5, row[1], row[2], row[3], row[4], row[5], row[6]);
      const half = (row.length - 12) / 2;
      players[0].playPose(row[7], row[8], row, 12, dt);
      players[1].playPose(row[9], row[10], row, 12 + half, dt);
      ball.tick(dt);
      hitEffect.tick(dt);
      court.userData.crowd.tick(dt, ball.state);
    },
    // the ball is about to be somewhere else: no streak across the court
    breakStreak() { if (ball) ball.setBall(false, 0, 0, 0, 0, 0, 0); },

    // advance every rig's cosmetic pose/stride + the ball spin/pulse. main.js
    // calls this once per render frame, right before renderer.render.
    tick(dt) {
      const bs = ball ? ball.state : null;
      if (players[0]) players[0].tick(dt, bs);
      if (players[1]) players[1].tick(dt, bs);
      if (ball) {
        const server = players.find((p) => p && p.heldBall);
        ball.showHeld(server ? server.heldBall : null);
        if (server && server.ballTapped && audio && !bs.active) audio.sfxServeBall(server.pos.x, server.pos.z);
      }
      for (const p of players) {
        if (!p || !p.thud) continue;
        if (audio) audio.sfxFall(p.pos.x, p.pos.z);
        onFall(p.side);
      }
      if (ball) ball.tick(dt);
      if (hitEffect) hitEffect.tick(dt);
      if (court) court.userData.crowd.tick(dt, bs);
      // footstep / landing / clay-slide SFX, derived from each rig's feet (no FFI)
      if (audio) {
        for (let side = 0; side < 2; side++) {
          const p = players[side];
          if (!p) { lastPos[side] = null; continue; }
          const { pos, vel } = p;
          const lp = lastPos[side];
          const placed = !lp || Math.hypot(pos.x - lp.x, pos.z - lp.z) > 0.6; // moved between points
          const sp = Math.hypot(vel.x, vel.z);
          if (!placed) {
            for (const { jump, height } of p.touchdowns) {
              if (jump) audio.sfxLanding(Math.sqrt(2 * 9.81 * height), surfaceId, pos.x, pos.z);
              else {
                // how much this step brakes or turns the run, m/s
                const turn = Math.hypot(vel.x - stepVel[side].x, vel.z - stepVel[side].z);
                audio.sfxFootstep(sp, surfaceId, pos.x, pos.z, turn);
              }
              stepVel[side] = { x: vel.x, z: vel.z };
            }
            const decel = dt > 0 ? (lastSpeed[side] - sp) / dt : 0;
            slideCd[side] -= dt;
            if (surfaceId === 'clay' && sp > 3 && decel > 6 && slideCd[side] <= 0) {
              audio.sfxSlide(Math.max(sp, lastSpeed[side]), pos.x, pos.z);
              if (p.slide) p.slide(); // cosmetic braking slide on the rig
              slideCd[side] = 0.45;
            }
          }
          lastPos[side] = { x: pos.x, z: pos.z };
          lastSpeed[side] = sp;
        }
      }
    },

    // --- read access for the camera rig ---
    getPlayer(side) {
      return players[side] || { pos: { x: 0, z: side === 0 ? 12.5 : -12.5 } };
    },
    getBall() {
      return ball ? ball.state : { active: false, pos: { x: 0, y: 0, z: 0 } };
    },
    // Where the ball on its way to the human comes down, before it has.
    getLanding() {
      return landing && ball && ball.state.active && ball.state.pos.z < landing.z ? landing : null;
    },
    isActive() { return ball !== null; },
  };
}
