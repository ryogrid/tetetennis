// Player rig: Three.js wrapper around the body (player/figure.js)
// and the animator (player/animator.js), plus the on-court overlays that travel
// with the human (reach zone, charge aura, hit-point rings).
//
// Movement physics is owned by the MoonBit logic, which pushes positions via
// setPlayer() and triggers swings / serves; everything here is cosmetic.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { deriveBodyMetrics } from './player/metrics.js';
import { bindPose, BONES } from './player/body-model.js';
import { createAnimator } from './player/animator.js';
import { createFigure, depthOnly, figureFor } from './player/figure.js';

const GHOST_OPACITY = 0.35; // human seen from the behind-player camera

// Reach sphere: shown while the human plays near the net, where a missed smash
// can mean "too high" as well as "too early". It is the limit the logic tests:
// `reach` metres sideways at any height the equator passes, and
// REACH_CENTRE_H + reach straight up (contact_quality in logic/shots).
const REACH_CENTRE_H = 1.15;
const NET_NEAR = 8.0; // fully visible from here to the net (m)
const NET_FAR = 9.5; // gone from here back

// Translucent reach sphere with a few guide lines, centred on the player.
function buildReachSphere(reach) {
  const group = new THREE.Group();
  group.position.y = REACH_CENTRE_H;
  group.visible = false;
  const add = (geo, opacity, side) => {
    const mat = new THREE.MeshBasicMaterial({ toneMapped: false,
      color: 0x3988ff, transparent: true, opacity, side, depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.userData.opacity = opacity;
    group.add(mesh);
    return mesh;
  };
  // Far wall only: the camera sits just outside the sphere behind the player,
  // so the near wall would only veil the whole view.
  add(new THREE.SphereGeometry(reach, 40, 24), 0.08, THREE.BackSide);
  // Guide lines leave out the part right in front of that camera.
  const line = (radius, arc, turn) => {
    const geo = new THREE.TorusGeometry(radius, 0.011, 6, 72, arc);
    return add(geo.applyMatrix4(turn), 0.55, THREE.FrontSide);
  };
  const arc = Math.PI * 1.45; // level lines: open behind the player
  for (const lat of [0, 0.7]) {
    const flat = new THREE.Matrix4().makeRotationX(-Math.PI / 2);
    const open = new THREE.Matrix4().makeRotationY((Math.PI - arc) / 2);
    const lift = new THREE.Matrix4().makeTranslation(0, reach * Math.sin(lat), 0);
    line(reach * Math.cos(lat), arc, lift.multiply(open).multiply(flat));
  }
  line(reach, Math.PI * 2, new THREE.Matrix4()); // beside and over the player
  // from the court in front, over the top, to a little behind the head
  line(reach, Math.PI * 0.95, new THREE.Matrix4().makeRotationY(Math.PI / 2)
    .multiply(new THREE.Matrix4().makeRotationZ(-Math.PI * 0.2)));
  return group;
}

// side: 0 = human (+z, faces -z), 1 = cpu (-z, rotated PI).
// reach: horizontal reach radius for the on-court reach circle.
// leftHanded: the whole player is the mirror image of the right-handed one, so
// the animator never needs to know: it is told of a mirrored court.
export function createPlayerRig({ side, color, reach, serveContactHeight, scene, leftHanded = false }) {
  const metrics = deriveBodyMetrics(reach, serveContactHeight);
  const isHuman = side === 0;
  const root = new THREE.Group();
  if (!isHuman) root.rotation.y = Math.PI;
  const mirror = leftHanded ? -1 : 1;
  const f = isHuman ? 1 : -1; // the court as this player sees it
  root.scale.x = mirror;
  scene.add(root);

  const animator = createAnimator({ metrics, side, reach, serveContactHeight });

  // The body arrives with the first match at the latest; until then there is only its place.
  let body = null;
  let gone = false;
  // Depth-only twins, drawn first while the human is translucent so only the
  // nearest surface shows instead of every limb behind every other one.
  const depthMeshes = [];
  let detail = 0;
  const pose = BONES.map(() => ({ p: [0, 0, 0], q: [0, 0, 0, 1], s: 1 })); // as last shown
  figureFor(() => !gone).then((figure) => {
    if (gone || !figure) return;
    body = createFigure(figure, { color, bind: bindPose(metrics) });
    root.add(body.group);
    if (isHuman) {
      for (const part of ['skin', 'fabric', 'gloss']) {
        const mesh = depthOnly(body.meshes[part]);
        mesh.renderOrder = 1;
        mesh.visible = false;
        depthMeshes.push(mesh);
        root.add(mesh);
      }
      for (const mesh of Object.values(body.meshes)) mesh.renderOrder = 2;
    }
    body.setPose(pose);
    body.setDetail(detail);
    if (p._transparent) { p._transparent = false; p.setTransparent(true); }
  }).catch((e) => console.error(e));

  function pushBones() {
    BONES.forEach((name, i) => {
      const from = animator.bones[name];
      pose[i].p = from.p; pose[i].q = from.q; pose[i].s = from.s;
    });
  }

  // The loose ends of the shirt and the shorts trail behind the body and swing back: a
  // damped spring, driven by how the hips move over the court.
  const lag = [0, 0, 0];
  const rate = [0, 0, 0];
  let hips = null;
  function swayCloth(dt) {
    const at = [p.pos.x * mirror * f, pose[0].p[1], p.pos.z * f];
    const moved = hips && dt > 0 && Math.hypot(at[0] - hips[0], at[2] - hips[2]) < 0.5; // not put elsewhere
    for (let i = 0; i < 3; i++) {
      const speed = moved ? (at[i] - hips[i]) / dt : 0;
      const want = Math.max(-0.05, Math.min(0.05, -speed * (i === 1 ? 0.022 : 0.0085)));
      for (let left = Math.min(dt, 0.1); left > 1e-5; left -= 1 / 120) {
        const h = Math.min(left, 1 / 120);
        rate[i] += ((want - lag[i]) * 260 - rate[i] * 13) * h;
        lag[i] += rate[i] * h;
      }
    }
    hips = at;
    if (body) body.sway.set(...lag);
  }

  const aids = new THREE.Group(); // reach zone, hit-point rings, charge aura: no part of the player
  root.add(aids);

  const p = {
    side,
    root,
    animator,
    isHuman,
    pos: { x: 0, z: isHuman ? 12.5 : -12.5 },
    vel: { x: 0, z: 0 },

    setPlayer(x, z, vx, vz) {
      this.pos.x = x; this.pos.z = z;
      this.vel.x = vx; this.vel.z = vz;
      root.position.set(x, 0, z);
      if (this._sphere) {
        const near = Math.max(0, Math.min(1, (NET_FAR - Math.abs(z)) / (NET_FAR - NET_NEAR)));
        this._sphere.visible = near > 0;
        for (const o of this._sphere.children) o.material.opacity = o.userData.opacity * near;
      }
    },

    startSwing(type, fh, motion) { animator.startSwing(type, fh, motion || ''); },
    // off the ground, `t` seconds before the ball is met at (x, y, z); (dx, dz) = the way
    startDive(dx, dz, x, y, z, t) {
      animator.startDive([dx * mirror * f, dz * f], [x * mirror * f, y, z * f], t);
    },
    // the body came down on the court in the last tick (m/s; 0 = no)
    get thud() { return animator.state.thud; },
    get diving() { return !!animator.state.dive; },
    // the server's ball before the toss, in the world, and whether it just touched the court
    get heldBall() {
      const h = animator.state.held;
      return h && { x: h[0] * f * mirror, y: h[1], z: h[2] * f };
    },
    get ballTapped() { return animator.state.tapped; },
    // on = the toss goes up; off = the server takes the serve stance
    serveAnim(on, kind) { if (on) animator.startServe(kind); else animator.awaitServe(); },
    receive() { animator.receive(); },
    holdServe() { animator.holdServe(); },
    // the serve is hit, as 'flat' | 'topspin' | 'slice'
    serveStruck(kind) { animator.serveAs(kind); },
    // hop as the opponent strikes, the universal "ready" move in tennis
    splitStep() { animator.splitStep(); },
    // between points: a fist pump of the racket arm, 'big' for a game; 'down' = beaten
    celebrate(kind) { animator.celebrateNow(kind || 'point'); },
    settle() { animator.settle(); },
    slide() { animator.slideNow(); },
    /** 0 = full, 1 = lighter (see quality.js). */
    setDetail(level) { detail = level; if (body) body.setDetail(level); },

    // what the replay records, and how it is put back: [x, z] and 8 numbers per
    // bone (position, quaternion, scale) from `at` on
    bones: BONES.map((name) => animator.bones[name]),
    playPose(x, z, rows, at, dt) {
      this.pos.x = x; this.pos.z = z;
      root.position.set(x, 0, z);
      for (const b of pose) {
        b.p = [rows[at], rows[at + 1], rows[at + 2]];
        b.q = [rows[at + 3], rows[at + 4], rows[at + 5], rows[at + 6]];
        b.s = rows[at + 7];
        at += 8;
      }
      swayCloth(dt);
    },
    // Television pictures show no playing aids.
    setAids(on) { aids.visible = on; },
    // feet that came down in the last tick: [{ foot, jump, height }]
    get touchdowns() { return animator.state.touchdowns; },

    // per-frame cosmetic advance; `ballState` ({active,pos}|null) lets the
    // player prepare for, watch and actually meet the real ball.
    tick(dt, ballState) {
      const ball = ballState && ballState.active ? ballState.pos : null;
      const seen = ball && mirror < 0 ? { x: -ball.x, y: ball.y, z: ball.z } : ball;
      animator.update(dt, this.pos.x * mirror, this.pos.z, seen);
      if (this._sphere) {
        const s = this._sphere.scale.x;
        this._sphere.scale.setScalar(s + ((this._sphereWant || 1) - s) * Math.min(1, dt * 14));
      }
      if (this._diveCue) this._diveRing.rotation.z += dt * (this._diveCue > 1 ? 2.4 : 0.8);
      pushBones();
      swayCloth(dt);
    },

    // `extra` (m): how much further the reach goes for a ball that can be smashed;
    // only the sphere shows it, the circle is for ground strokes.
    setReachZoneColor(hex, extra = 0) {
      this._sphereWant = 1 + extra / reach;
      if (this._reachMat) this._reachMat.color.setHex(hex);
      if (this._sphere) for (const o of this._sphere.children) o.material.color.setHex(hex);
    },

    // Charge aura: a vertical additive glow enveloping the body whose size and
    // brightness grow with the charge fraction. Additive blending brightens
    // rather than occludes, so the player stays readable (視認性).
    setAura(frac) {
      const g = this._aura;
      if (!g) return;
      const f = Math.max(0, Math.min(1, frac));
      if (f <= 0.01) { g.visible = false; return; }
      g.visible = true;
      const r = 0.35 + 0.55 * f; // radius: 0.35 → 0.90 m
      g.scale.set(r, 0.85 + 0.35 * f, r); // slight vertical stretch with charge
      if (this._auraMat) this._auraMat.opacity = 0.12 + 0.4 * f;
    },
    hideAura() { if (this._aura) this._aura.visible = false; },

    // Dashed ring round the reach circle: 1 = a dive will get this ball in a moment, 2 = now.
    setDiveCue(level) {
      if (!this._diveRing) return;
      this._diveCue = level;
      this._diveRing.visible = level > 0;
      this._diveRing.material.opacity = level > 1 ? 0.95 : 0.4;
    },

    // Dim the body + racket to translucent (eye-level camera) so the
    // incoming ball stays visible through the player; opaque in the other views.
    // Overlays (reach zone, hit-point rings) are untouched.
    setTransparent(on) {
      if (this._transparent === on) return;
      this._transparent = on;
      for (const mat of body ? body.materials : []) {
        mat.transparent = on;
        mat.opacity = on ? GHOST_OPACITY : 1;
        mat.needsUpdate = true; // blending state is cached on first render
      }
      for (const mesh of depthMeshes) mesh.visible = on;
    },

    dispose() {
      gone = true;
      scene.remove(root);
      aids.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
      for (const mesh of depthMeshes) mesh.material.dispose();
      if (body) body.dispose();
    },
  };
  animator.update(1e-3, p.pos.x * mirror, p.pos.z, null);
  pushBones();

  // Reach zone — filled ground circle showing the horizontal reach area.
  // Only for the human player.
  if (isHuman) {
    const circGeo = new THREE.CircleGeometry(reach, 48);
    const circMat = new THREE.MeshBasicMaterial({ toneMapped: false,
      color: 0x3988ff, transparent: true, opacity: 0.25, side: THREE.DoubleSide,
    });
    const circle = new THREE.Mesh(circGeo, circMat);
    circle.rotation.x = -Math.PI / 2;
    circle.position.y = 0.012;
    aids.add(circle);
    const dashes = [];
    for (let i = 0; i < 16; i++) {
      dashes.push(new THREE.RingGeometry(reach + 0.18, reach + 0.32, 4, 1, (i / 16) * Math.PI * 2, Math.PI / 14));
    }
    p._diveRing = new THREE.Mesh(mergeGeometries(dashes), new THREE.MeshBasicMaterial({ toneMapped: false,
      color: 0xffb03a, transparent: true, side: THREE.DoubleSide, depthWrite: false,
    }));
    for (const d of dashes) d.dispose();
    p._diveRing.rotation.x = -Math.PI / 2;
    p._diveRing.position.y = 0.018;
    p._diveRing.visible = false;
    aids.add(p._diveRing);
    p._reachMat = circMat;
    p._sphere = buildReachSphere(reach);
    aids.add(p._sphere);

    // Charge aura: an open, double-sided additive cylinder wrapping the torso.
    // Radius/height/opacity are driven by setAura; hidden at zero charge.
    const auraMat = new THREE.MeshBasicMaterial({ toneMapped: false,
      color: 0xffcf5a, transparent: true, opacity: 0.0,
      side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const aura = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, metrics.auraHeight, 24, 1, true), auraMat,
    );
    aura.position.y = metrics.auraHeight * 0.5;
    aura.visible = false;
    aids.add(aura);
    p._aura = aura;
    p._auraMat = auraMat;

    // Best hit-point markers: a hollow green ring on each side of the player at
    // waist/contact height. The hole is ~2x the ball diameter (ball Ø ≈ 0.10 m)
    // so the player can judge where to meet the ball. Standing in the rig root,
    // they follow the player; the torus plane (normal +z) faces the incoming
    // ball. Green harmonises with the on-court sweet-spot marker.
    const hitMat = new THREE.MeshBasicMaterial({ toneMapped: false,
      color: 0x49e08a, transparent: true, opacity: 0.6, side: THREE.DoubleSide,
    });
    for (const sx of [-1, 1]) {
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.10, 0.02, 10, 28), hitMat);
      hoop.position.set(sx * metrics.sweetSpotX, metrics.sweetSpotY, 0);
      aids.add(hoop);
    }
  }

  return p;
}
