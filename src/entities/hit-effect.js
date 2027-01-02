// Hit effect: a short coloured burst where the racket meets the ball.
//
// `index` (0..1) comes from the logic layer (@shots.shot_index) and sums up how
// good the shot was: contact quality scaled by charge. It drives the colour
// continuously (blue -> pale yellow -> orange -> red) and, only slightly, the
// size, so a glance at the burst says whether the shot was a good one.
import * as THREE from 'three';

const LIFE = 0.36;        // s
const CALM_LIFE = 0.32;   // s, reduced motion: a plain fade, nothing moves
const BASE_SIZE = 0.95;   // m across at index 0.5
const SIZE_SPAN = 0.3;    // index 0 -> 85 % of the size, 1 -> 115 %
const SPARKS = 8;
// Peak opacity of each part. Kept low: the burst only has to say "hit" and how
// good it was, the ball and the court stay visible through it.
const OPACITY = { glow: 0.42, star: 0.45, core: 0.5, ring: 0.3, sparks: 0.45 };

// sRGB colour stops, evenly read as cold -> warm.
const STOPS = [
  [0.0, 0x3f6dff],  // blue
  [0.25, 0x4fb4ff], // light blue
  [0.45, 0xfff0a0], // pale yellow
  [0.62, 0xffd21a], // yellow
  [0.8, 0xff8a12],  // orange
  [1.0, 0xff2a12],  // red
].map(([at, hex]) => [at, [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255]]);

/** Shot index (0..1) -> [r, g, b] in 0..255 sRGB; continuous over the range. */
export function hitColor(index) {
  const x = Math.min(1, Math.max(0, index));
  let i = 1;
  while (i < STOPS.length - 1 && x > STOPS[i][0]) i++;
  const [a, ca] = STOPS[i - 1];
  const [b, cb] = STOPS[i];
  const f = (x - a) / (b - a);
  return ca.map((v, k) => v + (cb[k] - v) * f);
}

/** Shot index (0..1) -> size of the burst in metres. */
export function hitSize(index) {
  const x = Math.min(1, Math.max(0, index));
  return BASE_SIZE * (1 + SIZE_SPAN * (x - 0.5));
}

function canvasTexture(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size / 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const softDisc = () => canvasTexture(64, (x, r) => {
  const g = x.createRadialGradient(r, r, 0, r, r, r);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.75)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 2 * r, 2 * r);
});

// eight tapered rays, alternately long and short
const starBurst = () => canvasTexture(128, (x, r) => {
  x.fillStyle = '#ffffff';
  x.beginPath();
  for (let i = 0; i < 16; i++) {
    const len = i % 2 ? 0.26 : (i % 4 ? 0.7 : 0.98);
    const a = (i / 16) * Math.PI * 2;
    x.lineTo(r + Math.cos(a) * r * len, r + Math.sin(a) * r * len);
  }
  x.closePath();
  x.fill();
});

const ringTexture = () => canvasTexture(128, (x, r) => {
  x.strokeStyle = '#ffffff';
  x.lineWidth = r * 0.13;
  x.beginPath();
  x.arc(r, r, r * 0.88, 0, Math.PI * 2);
  x.stroke();
});

export function createHitEffect(scene) {
  const group = new THREE.Group();
  const sprite = (tex, order) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ toneMapped: false,
      // drawn over the hitter: from behind, the body often covers the ball
      map: tex, transparent: true, opacity: 0, depthTest: false, depthWrite: false,
      toneMapped: false,
    }));
    s.renderOrder = order;
    group.add(s);
    return s;
  };
  const disc = softDisc();
  const glow = sprite(disc, 20);
  const ring = sprite(ringTexture(), 21);
  const star = sprite(starBurst(), 22);
  const core = sprite(disc, 24);

  const pos = new Float32Array(SPARKS * 3);
  const vel = new Float32Array(SPARKS * 3);
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const sparks = new THREE.Points(sparkGeo, new THREE.PointsMaterial({ toneMapped: false,
    map: disc, size: 0.13, transparent: true, opacity: 0, depthTest: false,
    depthWrite: false, toneMapped: false,
  }));
  sparks.frustumCulled = false;
  sparks.renderOrder = 23;
  group.add(sparks);
  scene.add(group);

  const color = new THREE.Color();
  const white = new THREE.Color(0xffffff);
  const parts = [glow, ring, star, core, sparks];
  let age = Infinity;
  let size = 1;
  let calm = false;
  // Stay in the scene, fully transparent, for the first frames, so that the
  // shaders are compiled before the first hit and not during it.
  let warm = 3;

  return {
    setReducedMotion(on) { calm = !!on; },
    show(x, y, z, index) {
      const [r, g, b] = hitColor(index);
      color.setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
      for (const p of parts) p.material.color.copy(color);
      core.material.color.lerp(white, 0.45);
      size = hitSize(index);
      group.position.set(x, y, z);
      star.material.rotation = Math.random() * Math.PI;
      for (let i = 0; i < SPARKS; i++) {
        const a = Math.random() * Math.PI * 2;
        const up = Math.random() * 2 - 1;
        const flat = Math.sqrt(1 - up * up);
        const v = size * (1.6 + Math.random() * 1.8);
        vel[i * 3] = Math.cos(a) * flat * v;
        vel[i * 3 + 1] = up * v;
        vel[i * 3 + 2] = Math.sin(a) * flat * v;
      }
      age = 0;
      group.visible = true;
      this.tick(0);
    },
    tick(dt) {
      if (!group.visible) return;
      if (age === Infinity) {
        if (--warm <= 0) group.visible = false;
        return;
      }
      age += dt;
      const f = age / (calm ? CALM_LIFE : LIFE);
      if (f >= 1) { group.visible = false; return; }
      const out = calm ? 0.6 : 1 - (1 - f) ** 3; // fast at first, then settling
      const fade = 1 - f * f;
      glow.scale.setScalar(size * (0.7 + 0.5 * out));
      glow.material.opacity = OPACITY.glow * fade;
      star.scale.setScalar(size * (0.55 + 0.6 * out));
      star.material.opacity = OPACITY.star * fade;
      core.scale.setScalar(size * 0.38 * (calm ? 1 : 1 - 0.7 * f));
      core.material.opacity = OPACITY.core * fade;
      ring.visible = !calm;
      ring.scale.setScalar(size * (0.3 + 1.15 * out));
      ring.material.opacity = OPACITY.ring * (1 - f);
      sparks.visible = !calm;
      for (let i = 0; i < pos.length; i++) pos[i] = vel[i] * out * 0.3;
      sparkGeo.attributes.position.needsUpdate = true;
      sparks.material.opacity = OPACITY.sparks * fade;
    },
    dispose() {
      scene.remove(group);
      for (const p of parts) {
        if (p.material.map) p.material.map.dispose();
        p.material.dispose();
      }
      sparkGeo.dispose(); // sprites share one static geometry owned by three
    },
  };
}
