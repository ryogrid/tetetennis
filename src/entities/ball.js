// Ball visuals: mesh, ground shadow blob (depth cue), landing ring decal,
// "stand here" sweet-spot marker + countdown ring, predicted-path trail,
// and past-position motion trail. Adapted from old/src/entities/ball.js.
//
// The physics state object is gone: the MoonBit logic drives the visuals via
// explicit args. setBall(active, px,py,pz, sx,sy,sz) positions the mesh/shadow
// and stores the spin for the per-frame tumble; tick(dt) advances the spin
// rotation and the ring/sweet pulse (formerly the tail of updateVisual()).
import * as THREE from 'three';
import { BALL_LIGHT } from '../court.js';

const VISUAL_R = 0.05; // slightly exaggerated for readability (physics uses 0.033)

// The seam of a real ball is one closed curve that winds twice round the sphere.
const SEAM = Array.from({ length: 121 }, (_, i) => {
  const t = (i / 120) * Math.PI * 2;
  const a = 0.75, b = 0.25;
  return [
    a * Math.cos(t) + b * Math.cos(3 * t),
    2 * Math.sqrt(a * b) * Math.sin(2 * t),
    a * Math.sin(t) - b * Math.sin(3 * t),
  ];
});

// Felt and seam, drawn once: colour (matted wool, darker where it is worn, the
// pale rubber seam) and height (the seam is a groove, the nap stands up).
// Texels are measured on the sphere, so nothing is squeezed at the poles.
function createBallTextures() {
  const W = 384, H = 192;
  const noise = (n) => { // smooth, wrapping, in 3D so there is no join
    const g = Float32Array.from({ length: n * n * n }, () => Math.random());
    const at = (x, y, z) => g[((x % n + n) % n) + n * ((y % n + n) % n) + n * n * ((z % n + n) % n)];
    return (x, y, z) => {
      const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
      const f = (v) => v * v * (3 - 2 * v);
      const u = f(x - X), v = f(y - Y), w = f(z - Z);
      const l = (a, b, t) => a + (b - a) * t;
      return l(
        l(l(at(X, Y, Z), at(X + 1, Y, Z), u), l(at(X, Y + 1, Z), at(X + 1, Y + 1, Z), u), v),
        l(l(at(X, Y, Z + 1), at(X + 1, Y, Z + 1), u), l(at(X, Y + 1, Z + 1), at(X + 1, Y + 1, Z + 1), u), v), w,
      );
    };
  };
  const soft = noise(8);
  const wool = noise(24);
  const make = () => {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const x = c.getContext('2d');
    return { c, x, img: x.createImageData(W, H) };
  };
  const col = make(), bump = make();
  for (let py = 0; py < H; py++) {
    const th = ((py + 0.5) / H) * Math.PI;
    const y = Math.cos(th), r = Math.sin(th);
    for (let px = 0; px < W; px++) {
      const ph = ((px + 0.5) / W) * Math.PI * 2;
      const x = -Math.cos(ph) * r, z = Math.sin(ph) * r; // as SphereGeometry maps uv
      let d2 = 9;
      for (const s of SEAM) {
        const e = (x - s[0]) ** 2 + (y - s[1]) ** 2 + (z - s[2]) ** 2;
        if (e < d2) d2 = e;
      }
      const d = Math.sqrt(Math.max(0, d2 - 0.0002)); // evens out the sampled curve
      const seam = 1 - Math.min(1, Math.max(0, (d - 0.045) / 0.035));
      const lip = Math.max(0, 1 - Math.abs(d - 0.11) / 0.05); // felt curls up at the cut edge
      const blotch = soft(x * 3 + 9, y * 3 + 9, z * 3 + 9);
      const nap = wool(x * 11 + 40, y * 11 + 40, z * 11 + 40) * 0.6 + Math.random() * 0.4;
      const f = 0.86 + blotch * 0.14 + (nap - 0.5) * 0.28 - lip * 0.1;
      const o = (py * W + px) * 4;
      const mix = (a, b) => a + (b - a) * seam;
      col.img.data.set([mix(222 * f, 236), mix(240 * f, 236), mix(66 * f, 224), 255], o);
      const h = (0.45 + nap * 0.45 + lip * 0.15) * (1 - seam) + 0.12 * seam;
      bump.img.data.set([h * 255, h * 255, h * 255, 255], o);
    }
  }
  return [col, bump].map(({ c, x, img }, i) => {
    x.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    if (i === 0) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  });
}

let _ballTex = null;
function ballMaterial() {
  if (!_ballTex) _ballTex = createBallTextures();
  const mat = new THREE.MeshLambertMaterial({
    toneMapped: false, map: _ballTex[0], bumpMap: _ballTex[1], bumpScale: 1.6,
    emissive: 0x2a2f08, emissiveIntensity: 0.5,
  });
  // Loose fibres catch the light round the edge: the rim glows instead of
  // darkening the way a smooth ball does, and the light wraps past the terminator.
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.ballLight = BALL_LIGHT;
    sh.fragmentShader = `uniform vec2 ballLight;\n${sh.fragmentShader}`.replace('#include <lights_fragment_end>', `
      #include <lights_fragment_end>
      reflectedLight.directDiffuse *= ballLight.x;
      reflectedLight.indirectDiffuse *= ballLight.y;`).replace('#include <opaque_fragment>', `
      float rim = 1.0 - clamp(dot(normalize(vNormal), normalize(vViewPosition)), 0.0, 1.0);
      outgoingLight += diffuseColor.rgb * (0.10 + 0.42 * rim * rim * rim);
      #include <opaque_fragment>`);
  };
  return mat;
}

// Soft radial-alpha disc, reused for the bounce dust particles.
let _discTex = null;
function discTexture() {
  if (_discTex) return _discTex;
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 32, 32);
  _discTex = new THREE.CanvasTexture(c);
  return _discTex;
}

export function createBallEntity(scene) {
  // latest state pushed by setBall(); the camera reads .active/.pos
  const state = {
    active: false,
    pos: { x: 0, y: 0, z: 0 },
    spin: { x: 0, y: 0, z: 0 },
  };

  // past-position ring buffer for the motion trail
  const hist = [];

  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(VISUAL_R, 32, 20),
    ballMaterial(),
  );
  mesh.castShadow = true;
  // A dark edge for a ball that is up in front of the bright sky.
  const edge = new THREE.Mesh(
    new THREE.SphereGeometry(VISUAL_R * 1.5, 16, 10),
    new THREE.MeshBasicMaterial({ toneMapped: false, color: 0x14304f, side: THREE.BackSide, transparent: true, depthWrite: false }),
  );
  edge.renderOrder = 2; // after the sky
  edge.visible = false;
  mesh.add(edge);
  scene.add(mesh);

  const blob = new THREE.Mesh(
    new THREE.CircleGeometry(0.18, 40),
    new THREE.MeshBasicMaterial({ toneMapped: false, color: 0x000000, transparent: true, opacity: 0.45 }),
  );
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.011;
  scene.add(blob);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.14, 0.22, 24),
    new THREE.MeshBasicMaterial({ toneMapped: false, color: 0xffe34d, transparent: true, opacity: 0.65, side: THREE.DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.013;
  ring.visible = false;
  scene.add(ring);

  // predicted-path trail: dots from just before the bounce through the
  // post-bounce arc (yellow = incoming, cyan = after the bounce)
  const TRAIL_CAP = 64;
  const trail = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.035, 8, 6),
    new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true, opacity: 0.8 }),
    TRAIL_CAP,
  );
  trail.instanceColor = new THREE.InstancedBufferAttribute(
    new Float32Array(TRAIL_CAP * 3), 3,
  );
  trail.count = 0;
  trail.visible = false;
  trail.frustumCulled = false;
  scene.add(trail);
  const _m = new THREE.Matrix4();
  const _cPre = new THREE.Color(0xffe34d);
  const _cPost = new THREE.Color(0x39d7ff);
  const _cIdeal = new THREE.Color(0xff8a3d); // ideal (waist-height) hit point

  // past-position motion trail: fading spheres behind the ball
  const PAST_CAP = 64;
  const pastTrail = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.035, 8, 6),
    new THREE.MeshBasicMaterial({ toneMapped: false,
      color: 0xc8e030,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    }),
    PAST_CAP,
  );
  pastTrail.instanceColor = new THREE.InstancedBufferAttribute(
    new Float32Array(PAST_CAP * 3), 3,
  );
  pastTrail.count = 0;
  pastTrail.visible = false;
  pastTrail.frustumCulled = false;
  scene.add(pastTrail);
  const _mPast = new THREE.Matrix4();
  const _cBall = new THREE.Color(0xc8e030);
  const _cDark = new THREE.Color(0x141605);
  const _cTmp = new THREE.Color();

  // "stand here" marker: a large, bright circle on the court showing where the
  // player should stand to make a clean contact (only the player's current side
  // of the ideal hit point is shown — driven from the logic layer).
  const SWEET_COL = 0x6dff5a; // bright green, distinct from the orange hit point
  const sweet = new THREE.Group();
  const sweetRing = new THREE.Mesh(
    new THREE.RingGeometry(0.52, 0.70, 36),
    new THREE.MeshBasicMaterial({ toneMapped: false, color: SWEET_COL, transparent: true, opacity: 0.75, side: THREE.DoubleSide }),
  );
  const sweetDot = new THREE.Mesh(
    new THREE.CircleGeometry(0.16, 24),
    new THREE.MeshBasicMaterial({ toneMapped: false, color: SWEET_COL, transparent: true, opacity: 0.5 }),
  );
  // countdown ring: starts wide and shrinks onto the sweet ring as the ideal
  // contact instant approaches, so depth-over-time is read in-world
  const sweetCount = new THREE.Mesh(
    new THREE.RingGeometry(0.52, 0.62, 36),
    new THREE.MeshBasicMaterial({ toneMapped: false, color: SWEET_COL, transparent: true, opacity: 0.85, side: THREE.DoubleSide }),
  );
  sweetCount.visible = false;
  sweet.add(sweetRing, sweetDot, sweetCount);
  sweet.rotation.x = -Math.PI / 2;
  sweet.position.y = 0.012;
  sweet.visible = false;
  scene.add(sweet);

  // --- bounce VFX: dust puff + skid marks (immersion 05 §5.3) ---
  const DUST_CAP = 24;
  const dust = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ toneMapped: false,
      map: discTexture(), transparent: true, opacity: 0.55,
      depthWrite: false, color: 0xc8895a,
    }),
    DUST_CAP,
  );
  dust.count = 0;
  dust.visible = false;
  dust.frustumCulled = false;
  scene.add(dust);
  const dustP = []; // active particles {x,y,z,vx,vy,vz,life,max,sz}
  const _mDust = new THREE.Matrix4();
  const _qId = new THREE.Quaternion();
  const _sDust = new THREE.Vector3();
  const _pDust = new THREE.Vector3();

  // skid marks: a ring buffer of flat ground decals that fade out (clay/grass)
  const MARK_CAP = 14;
  const marks = [];
  for (let i = 0; i < MARK_CAP; i++) {
    const mk = new THREE.Mesh(
      new THREE.PlaneGeometry(0.5, 0.2),
      new THREE.MeshBasicMaterial({ toneMapped: false, color: 0x7a3b1e, transparent: true, opacity: 0, depthWrite: false }),
    );
    mk.rotation.x = -Math.PI / 2;
    mk.position.y = 0.013;
    mk.visible = false;
    scene.add(mk);
    marks.push({ mesh: mk, life: 0, max: 1, op0: 0 });
  }
  let markHead = 0;

  const _spinAxis = new THREE.Vector3();
  let ringT = 0;
  let speed = 0; // m/s, from the positions drawn
  const last = { x: 0, y: 0, z: 0, active: false };
  let held = null; // the server's ball before the toss: a picture only
  const slip = new THREE.Vector3(); // from there over to the toss

  return {
    state,
    mesh,
    // active + position + spin (rad/s) of the ball this frame.
    setBall(active, px, py, pz, sx, sy, sz) {
      if (active && held) slip.set(held.x - px, held.y - py, held.z - pz);
      if (active) held = null;
      state.active = active;
      state.pos.x = px; state.pos.y = py; state.pos.z = pz;
      state.spin.x = sx; state.spin.y = sy; state.spin.z = sz;
      mesh.visible = active;
      blob.visible = active && py < 12;
      mesh.position.set(px + slip.x, Math.max(py + slip.y, VISUAL_R), pz + slip.z);
      blob.position.x = px;
      blob.position.z = pz;
      // Always-readable shadow: darkens and tightens as the ball nears the
      // ground so the landing spot reads clearly.
      const h = Math.min(py / 8, 1);
      blob.material.opacity = 0.30 + 0.25 * (1 - h);
      blob.scale.setScalar(1 + h * 0.9);
      // motion trail: record visual position
      if (active) {
        hist.push({ x: px, y: Math.max(py, VISUAL_R), z: pz });
        if (hist.length > 32) hist.shift();
      } else {
        hist.length = 0;
      }
    },
    /** The server's ball before the toss, in world coordinates; null = none. Not part of `state`. */
    showHeld(p) {
      if (state.active) return;
      held = p;
      mesh.visible = !!p;
      blob.visible = !!p;
      slip.set(0, 0, 0);
      if (!p) return;
      mesh.position.set(p.x, Math.max(p.y, VISUAL_R), p.z);
      blob.position.x = p.x; blob.position.z = p.z;
      blob.material.opacity = 0.4;
      blob.scale.setScalar(1);
    },
    // Spawn a bounce puff (+ a fading skid mark on gritty surfaces) at the
    // bounce point, scaled by impact speed. Driven from the logic layer via
    // host_bounce_fx → render.bounceFx. (immersion 05 §5.3)
    bounceFx(x, z, speed, surface) {
      const fast = Math.min(speed / 25, 1);
      const tint = surface === 'clay' ? 0xc8895a
        : surface === 'grass' ? 0x9fc77a : 0xc9c9c9;
      dust.material.color.setHex(tint);
      dust.material.opacity = surface === 'clay' ? 0.6 : 0.32;
      const k = surface === 'clay'
        ? 6 + ((fast * 10) | 0)
        : 2 + ((fast * 4) | 0);
      for (let i = 0; i < k; i++) {
        const ang = Math.random() * Math.PI * 2;
        const sp = (0.35 + Math.random() * 1.1) * (0.6 + fast);
        dustP.push({
          x, y: 0.03, z,
          vx: Math.cos(ang) * sp,
          vy: 0.5 + Math.random() * 1.3 * (0.5 + fast),
          vz: Math.sin(ang) * sp,
          life: 0, max: 0.35 + Math.random() * 0.35,
          sz: 0.10 + Math.random() * 0.14,
        });
      }
      if (dustP.length > DUST_CAP) dustP.splice(0, dustP.length - DUST_CAP);
      // gritty surfaces leave a visible skid streak
      if ((surface === 'clay' || surface === 'grass') && speed > 4) {
        const mk = marks[markHead];
        markHead = (markHead + 1) % MARK_CAP;
        mk.mesh.visible = true;
        mk.mesh.position.set(x, 0.013, z);
        mk.mesh.rotation.set(-Math.PI / 2, 0, Math.random() * Math.PI);
        mk.mesh.scale.set(0.6 + fast * 0.9, 1, 1);
        mk.op0 = surface === 'clay' ? 0.5 : 0.22;
        mk.max = mk.life = surface === 'clay' ? 12 : 6;
        mk.mesh.material.color.setHex(surface === 'clay' ? 0x7a3b1e : 0x3a5a28);
        mk.mesh.material.opacity = mk.op0;
      }
    },
    // Felt dust where the ball hit a wall; (nx, nz) points back to the court.
    wallFx(x, y, z, nx, nz, speed) {
      dust.material.color.setHex(0xd6dcc0);
      dust.material.opacity = 0.4;
      const n = 3 + ((Math.min(speed / 25, 1) * 5) | 0);
      for (let i = 0; i < n; i++) {
        const out = 0.3 + Math.random() * 0.9;
        const side = (Math.random() - 0.5) * 2.2;
        dustP.push({
          x: x + nx * 0.06, y, z: z + nz * 0.06,
          vx: nx * out + nz * side, vy: (Math.random() - 0.35) * 2, vz: nz * out + nx * side,
          life: 0, max: 0.4 + Math.random() * 0.4, sz: 0.14 + Math.random() * 0.2,
        });
      }
      if (dustP.length > DUST_CAP) dustP.splice(0, dustP.length - DUST_CAP);
    },
    // Keeps the far ball at least `px` pixels wide on a small screen.
    fitTo(camera, viewHeight, px = 3) {
      const d = camera.position.distanceTo(mesh.position);
      const wide = (VISUAL_R / (Math.tan((camera.fov * Math.PI) / 360) * d)) * viewHeight;
      mesh.scale.setScalar(Math.min(3, Math.max(1, px / wide)));
      // seen against the sky from about the height of the camera on
      const up = Math.min(1, Math.max(0, mesh.position.y - camera.position.y + 1));
      edge.visible = mesh.visible && up > 0;
      edge.material.opacity = up * 0.9;
    },
    // per-frame cosmetic advance: spin tumble + ring/sweet pulse
    tick(dt) {
      slip.multiplyScalar(Math.exp(-dt / 0.03));
      if (slip.lengthSq() < 1e-6) slip.set(0, 0, 0);
      const p = state.pos;
      if (state.active && last.active && dt > 0) {
        const v = Math.min(70, Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z) / dt);
        speed += (v - speed) * Math.min(1, dt * 25);
      }
      last.x = p.x; last.y = p.y; last.z = p.z; last.active = state.active;
      // Spin-based rotation: the white seam lines tumble with the spin so
      // the player can read topspin (rolls forward), slice (spins back), etc.
      const s = state.spin;
      const mag = Math.hypot(s.x, s.y, s.z);
      if (state.active && mag > 0.1) {
        const vis = Math.min(mag * 0.5, 50); // cap for readability
        _spinAxis.set(s.x, s.y, s.z).normalize();
        mesh.rotateOnWorldAxis(_spinAxis, vis * dt);
      }
      ringT += dt;
      if (ring.visible) {
        ring.scale.setScalar(1 + 0.12 * Math.sin(ringT * 9));
      }
      if (sweet.visible) {
        sweet.scale.setScalar(1 + 0.07 * Math.sin(ringT * 5));
      }
      // --- streak behind the ball: as far as it flies in 80 ms, like the blur a
      // camera records, so that pace can be seen ---
      const LEN = Math.max(0.9, Math.min(3.4, speed * 0.08));
      const GAP = LEN / 58;
      if (state.active && hist.length >= 1) {
        const pts = [];
        let dist = 0;
        const cy = Math.max(state.pos.y, VISUAL_R);
        pts.push({ x: state.pos.x, y: cy, z: state.pos.z });

        let px = state.pos.x, py = cy, pz = state.pos.z;
        for (let i = hist.length - 1; i >= 0 && dist < LEN && pts.length < PAST_CAP; i--) {
          const h = hist[i];
          const dx = px - h.x, dy = py - h.y, dz = pz - h.z;
          const seg = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (seg < 0.001) continue;
          const rem = LEN - dist;
          if (seg <= rem) {
            if (seg > GAP * 1.6) {
              // interpolate intermediate points for smoothness
              const steps = Math.min(Math.ceil(seg / GAP), PAST_CAP - pts.length);
              for (let s = 1; s <= steps && pts.length < PAST_CAP; s++) {
                const t = s / (steps + 1);
                pts.push({ x: px - dx * t, y: py - dy * t, z: pz - dz * t });
              }
            }
            pts.push({ x: h.x, y: h.y, z: h.z });
            dist += seg;
          } else {
            // partial step to end exactly there
            const t = rem / seg;
            if (rem > GAP * 1.6) {
              const substeps = Math.min(Math.ceil(rem / GAP), PAST_CAP - pts.length);
              for (let s = 1; s <= substeps && pts.length < PAST_CAP; s++) {
                const tt = (t * s) / substeps;
                pts.push({ x: px - dx * tt, y: py - dy * tt, z: pz - dz * tt });
              }
            } else {
              pts.push({ x: px - dx * t, y: py - dy * t, z: pz - dz * t });
            }
            dist = LEN;
          }
          px = h.x; py = h.y; pz = h.z;
        }

        const n = Math.min(pts.length, PAST_CAP);
        for (let i = 0; i < n; i++) {
          const frac = n > 1 ? i / (n - 1) : 0; // 0 = newest, 1 = oldest
          const sc = 0.90 - frac * 0.78; // newest ~0.90, oldest ~0.12
          _mPast.makeScale(sc, sc, sc);
          _mPast.setPosition(pts[i].x, pts[i].y, pts[i].z);
          pastTrail.setMatrixAt(i, _mPast);
          _cTmp.lerpColors(_cBall, _cDark, frac);
          pastTrail.setColorAt(i, _cTmp);
        }
        pastTrail.count = n;
        pastTrail.instanceMatrix.needsUpdate = true;
        pastTrail.instanceColor.needsUpdate = true;
        pastTrail.visible = n > 0;
      } else if (!state.active) {
        pastTrail.visible = false;
        pastTrail.count = 0;
        hist.length = 0;
      }

      // --- bounce dust: integrate + compact the active particles ---
      if (dustP.length) {
        let w = 0;
        for (let i = 0; i < dustP.length; i++) {
          const p = dustP[i];
          p.life += dt;
          if (p.life >= p.max) continue; // expired → drop
          p.vy -= 2.2 * dt;              // light gravity
          p.vx *= 1 - 1.5 * dt;
          p.vz *= 1 - 1.5 * dt;
          p.x += p.vx * dt;
          p.y = Math.max(0.02, p.y + p.vy * dt);
          p.z += p.vz * dt;
          dustP[w++] = p;
        }
        dustP.length = w;
        const cnt = Math.min(w, DUST_CAP);
        for (let i = 0; i < cnt; i++) {
          const p = dustP[i];
          const fr = p.life / p.max;
          const fade = fr > 0.6 ? 1 - (fr - 0.6) / 0.4 : 1; // shrink out near end
          const sc = p.sz * (0.5 + fr * 1.6) * fade;
          _pDust.set(p.x, p.y, p.z);
          _sDust.set(sc, sc, sc);
          _mDust.compose(_pDust, _qId, _sDust);
          dust.setMatrixAt(i, _mDust);
        }
        dust.count = cnt;
        dust.instanceMatrix.needsUpdate = true;
        dust.visible = cnt > 0;
      } else if (dust.visible) {
        dust.visible = false;
        dust.count = 0;
      }

      // --- skid marks: fade out over their lifetime ---
      for (const mk of marks) {
        if (!mk.mesh.visible) continue;
        mk.life -= dt;
        if (mk.life <= 0) { mk.mesh.visible = false; continue; }
        mk.mesh.material.opacity = mk.op0 * (mk.life / mk.max);
      }
    },
    showLanding(x, z) {
      ring.visible = true;
      ring.position.x = x;
      ring.position.z = z;
    },
    hideLanding() { ring.visible = false; },
    // show/position the sweet marker and drive the countdown ring.
    setSweet(show, x, y, z, cdShow, cdFrac, cdGood) {
      sweet.visible = show;
      if (show) {
        sweet.position.x = x;
        sweet.position.z = z;
      }
      if (show && cdShow) {
        const f = Math.max(0, Math.min(1, cdFrac));
        sweetCount.visible = true;
        sweetCount.scale.setScalar(1 + f * 1.6);
        sweetCount.material.color.setHex(cdGood ? 0xb6ff4a : SWEET_COL);
        sweetCount.material.opacity = 0.5 + 0.4 * (1 - f);
      } else {
        sweetCount.visible = false;
      }
    },
    // arr: flat [x,y,z,afterBounce, ...]; idealIdx / idealIdx2 (optional) mark the
    // rising and descending waist-height contact points — drawn bigger and orange
    showTrail(arr, idealIdx = -1, idealIdx2 = -1) {
      const n = Math.min((arr.length / 4) | 0, TRAIL_CAP);
      for (let i = 0; i < n; i++) {
        const o = i * 4;
        const x = arr[o], y = arr[o + 1], z = arr[o + 2];
        const afterBounce = arr[o + 3];
        const ideal = i === idealIdx || i === idealIdx2;
        const sc = ideal ? 2.2 : 1;
        _m.makeScale(sc, sc, sc);
        _m.setPosition(x, Math.max(y, 0.04), z);
        trail.setMatrixAt(i, _m);
        trail.setColorAt(i, ideal ? _cIdeal : (afterBounce ? _cPost : _cPre));
      }
      trail.count = n;
      trail.instanceMatrix.needsUpdate = true;
      trail.instanceColor.needsUpdate = true;
      trail.visible = n > 0;
    },
    hideTrail() {
      trail.visible = false;
      trail.count = 0;
    },
    dispose() {
      scene.remove(mesh, blob, ring, sweet, trail, pastTrail, dust);
      dust.geometry.dispose();
      if (dust.material.map) dust.material.map.dispose();
      dust.material.dispose();
      for (const mk of marks) {
        scene.remove(mk.mesh);
        mk.mesh.geometry.dispose();
        mk.mesh.material.dispose();
      }
      mesh.geometry.dispose();
      mesh.material.dispose();
      edge.geometry.dispose();
      edge.material.dispose();
      blob.geometry.dispose();
      blob.material.dispose();
      ring.geometry.dispose();
      ring.material.dispose();
      trail.geometry.dispose();
      trail.material.dispose();
      pastTrail.geometry.dispose();
      pastTrail.material.dispose();
      sweetRing.geometry.dispose();
      sweetRing.material.dispose();
      sweetDot.geometry.dispose();
      sweetDot.material.dispose();
      sweetCount.geometry.dispose();
      sweetCount.material.dispose();
    },
  };
}
