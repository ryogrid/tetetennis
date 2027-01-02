// Acrylic hard court: sanded paint with a fine grain up close, and the wear of
// play further out (rolled streaks, dulled paint where players stand, shoe
// scuffs and ball marks). Everything is drawn once into two textures.
import * as THREE from 'three';
import { SHADED } from './officials.js';
import { WALL } from './walls.js';
import { strips, seeded } from './geometry.js';

const GRAIN_M = 0.55;         // metres per grain tile
const WEAR_W = 18, WEAR_L = 36; // metres covered by the wear map, centred on the net
const LINE = 0.05, BASELINE = 0.1;

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

// Sand in the paint: colour speckle in rgb-ish greys plus the matching normals.
function grainTextures(rnd) {
  const S = 256;
  const h = new Float32Array(S * S);
  for (let i = 0; i < h.length; i++) h[i] = rnd() * 0.35;
  for (let k = 0; k < 5200; k++) { // grains, wrapping round the edges
    const cx = (rnd() * S) | 0, cy = (rnd() * S) | 0;
    const amp = 0.35 + rnd() * 0.65;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const i = ((cy + dy + S) % S) * S + ((cx + dx + S) % S);
        h[i] = Math.max(h[i], amp * (dx && dy ? 0.35 : dx || dy ? 0.65 : 1));
      }
    }
  }
  const [cc, cx] = canvas(S, S);
  const [nc, nx] = canvas(S, S);
  const ci = cx.createImageData(S, S);
  const ni = nx.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const v = 190 + h[i] * 65 - (h[i] < 0.06 ? 28 : 0);
      ci.data.set([v, v, v, 255], i * 4);
      const gx = h[y * S + ((x + 1) % S)] - h[y * S + ((x + S - 1) % S)];
      const gy = h[((y + 1) % S) * S + x] - h[((y + S - 1) % S) * S + x];
      const l = Math.hypot(gx * 0.55, gy * 0.55, 1);
      ni.data.set([128 - (gx * 0.55 / l) * 127, 128 + (gy * 0.55 / l) * 127, 128 + 127 / l, 255], i * 4);
    }
  }
  cx.putImageData(ci, 0, 0);
  nx.putImageData(ni, 0, 0);
  return [cc, nc].map((c, i) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / GRAIN_M, 1 / GRAIN_M); // uv are metres
    t.anisotropy = 4;
    if (i === 0) t.colorSpace = THREE.NoColorSpace; // a plain factor, not a colour
    return t;
  });
}

// Grey factor around 0.5 (= paint as new); lighter = dusty and dulled.
function wearTexture(rnd) {
  const W = 512, H = 1024;
  const [c, x] = canvas(W, H);
  const X = (m) => (m / WEAR_W + 0.5) * W;
  const Z = (m) => (m / WEAR_L + 0.5) * H;
  const px = W / WEAR_W;
  x.fillStyle = 'rgb(128,128,128)';
  x.fillRect(0, 0, W, H);

  // uneven coats: blurred blotches at three sizes
  for (const [n, a] of [[6, 0.1], [18, 0.09], [60, 0.07]]) {
    const [b, bx] = canvas(n, n * 2);
    const im = bx.createImageData(n, n * 2);
    for (let i = 0; i < n * n * 2; i++) {
      const v = rnd() * 255;
      im.data.set([v, v, v, 255], i * 4);
    }
    bx.putImageData(im, 0, 0);
    x.globalAlpha = a;
    x.imageSmoothingEnabled = true;
    x.drawImage(b, 0, 0, W, H);
  }
  // the squeegee's passes along the court
  for (let m = -WEAR_W / 2; m < WEAR_W / 2; m += 0.75) {
    x.globalAlpha = 0.025 + rnd() * 0.035;
    x.fillStyle = rnd() < 0.5 ? '#fff' : '#000';
    x.fillRect(X(m), 0, 0.75 * px, H);
  }

  // paint dulled by feet: behind both baselines, along the T
  const dull = (cx, cz, rx, rz, a) => {
    x.save();
    x.translate(X(cx), Z(cz));
    x.scale(rx * px, rz * px);
    const g = x.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, `rgba(235,232,222,${a})`);
    g.addColorStop(0.6, `rgba(235,232,222,${a * 0.5})`);
    g.addColorStop(1, 'rgba(235,232,222,0)');
    x.globalAlpha = 1;
    x.fillStyle = g;
    x.fillRect(-1, -1, 2, 2);
    x.restore();
  };
  for (const s of [-1, 1]) {
    dull(0, s * 12.6, 4.6, 1.5, 0.2);
    dull(1.9, s * 12.2, 1.6, 0.9, 0.14);
    dull(-1.9, s * 12.2, 1.6, 0.9, 0.14);
    dull(0, s * 6.6, 2.4, 1.6, 0.07);
  }

  // shoe scuffs, mostly where players brake, and ball marks in the service boxes
  x.lineCap = 'round';
  for (let i = 0; i < 230; i++) {
    const s = rnd() < 0.5 ? -1 : 1;
    const cx = (rnd() + rnd() + rnd() - 1.5) * 5.2;
    const cz = s * (rnd() < 0.82 ? 12.1 + (rnd() - 0.45) * 2.6 : 3 + rnd() * 7);
    const a = (rnd() - 0.5) * 1.1;
    const l = 0.12 + rnd() * 0.42;
    x.globalAlpha = 0.07 + rnd() * 0.16;
    x.strokeStyle = rnd() < 0.72 ? '#14161a' : '#f2efe6';
    x.lineWidth = (0.02 + rnd() * 0.05) * px;
    x.beginPath();
    x.moveTo(X(cx - Math.cos(a) * l), Z(cz - Math.sin(a) * l));
    x.quadraticCurveTo(X(cx), Z(cz + (rnd() - 0.5) * 0.12), X(cx + Math.cos(a) * l), Z(cz + Math.sin(a) * l));
    x.stroke();
  }
  for (let i = 0; i < 260; i++) {
    const s = rnd() < 0.5 ? -1 : 1;
    const deep = rnd() < 0.55;
    x.globalAlpha = 0.06 + rnd() * 0.12;
    x.fillStyle = rnd() < 0.6 ? '#eef0d2' : '#1a1d20';
    x.beginPath();
    x.ellipse(X((rnd() - 0.5) * 8), Z(s * (deep ? 7 + rnd() * 4.6 : 2.5 + rnd() * 3.8)),
      0.035 * px, (0.045 + rnd() * 0.04) * px, 0, 0, Math.PI * 2);
    x.fill();
  }
  // fade to untouched paint at the edge: beyond it the edge pixel repeats
  x.globalAlpha = 1;
  for (const [x0, y0, x1, y1] of [[0, 0, 40, 0], [W, 0, W - 40, 0], [0, 0, 0, 40], [0, H, 0, H - 40]]) {
    const g = x.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, 'rgba(128,128,128,1)');
    g.addColorStop(1, 'rgba(128,128,128,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, W, H);
  }
  const t = new THREE.CanvasTexture(c);
  t.flipY = false; // row 0 = far end (-z)
  t.anisotropy = 4;
  return t;
}

// Grain and wear over a flat colour. The grain is read twice at unrelated scales
// so that its tile never shows as a pattern.
function paintMaterial(color, [grain, normal], wear, wearGain) {
  const mat = new THREE.MeshLambertMaterial({
    color, map: grain, normalMap: normal, normalScale: new THREE.Vector2(0.6, 0.6),
  });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.wearMap = { value: wear };
    sh.uniforms.wearGain = { value: wearGain };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vMetre;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMetre = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vMetre;\nuniform sampler2D wearMap;\nuniform float wearGain;')
      .replace('#include <map_fragment>', `
        float grain = texture2D(map, vMapUv).r * 0.6
          + texture2D(map, vMapUv.yx * 0.317 + 0.37).r * 0.4;
        diffuseColor.rgb *= max(0.0, 1.0 + (grain - 0.80) * 1.9);
        float worn = texture2D(wearMap, vMetre / vec2(${WEAR_W.toFixed(1)}, ${WEAR_L.toFixed(1)}) + 0.5).r - 0.5;
        // dust greys the paint, dirt only darkens it
        diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 + worn * 2.1 * wearGain),
          vec3(dot(diffuseColor.rgb, vec3(0.33))) * 1.4, clamp(worn * 1.3 * wearGain, 0.0, 0.5));`);
  };
  // the two gains share one program: the gain is a uniform
  mat.customProgramCacheKey = () => 'court-paint';
  return mat;
}

/** Soft shade under what stands beside the court and along the foot of the stands, painted on:
    only the players and the ball cast a real one. */
function buildShade() {
  const pos = [];
  const col = [];
  const at = (x, z, a) => { pos.push(x, 0.007, z); col.push(0.01, 0.03, 0.06, a); };
  const quad = (p, q, r, s) => { for (const v of [p, q, r, p, r, s]) at(...v); };
  const N = 16;
  for (const [x, z, w, d] of SHADED) {
    for (let i = 0; i < N; i++) {
      const on = (k, r, a) => { const t = (k / N) * Math.PI * 2; return [x - 0.16 * r + Math.sin(t) * w * r * 0.5, z - 0.1 * r + Math.cos(t) * d * r * 0.5, a]; };
      quad(on(i, 0, 0.5), on(i, 0.55, 0.42), on(i + 1, 0.55, 0.42), on(i + 1, 0, 0.5));
      quad(on(i, 0.55, 0.42), on(i, 1.15, 0), on(i + 1, 1.15, 0), on(i + 1, 0.55, 0.42));
    }
  }
  const X = WALL.x, Z = WALL.z;
  // the stand on the sunny side throws its shade inwards; in the other corners light is only scarce
  const side = (x, to, mid, a) => {
    quad([x, -Z, a], [x, Z, a], [x + to * mid, Z, a * 0.8], [x + to * mid, -Z, a * 0.8]);
    quad([x + to * mid, -Z, a * 0.8], [x + to * mid, Z, a * 0.8], [x + to * (mid + 0.35), Z, 0], [x + to * (mid + 0.35), -Z, 0]);
  };
  side(X, -1, 0.75, 0.42);
  side(-X, 1, 0.1, 0.34);
  quad([-X, -Z, 0.36], [X, -Z, 0.36], [X, -Z + 0.5, 0], [-X, -Z + 0.5, 0]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  }));
  mesh.renderOrder = -3;
  return mesh;
}

/** Ground, court and lines: four meshes, two paint textures and a wear map. */
export function buildSurface(theme, C) {
  const group = new THREE.Group();
  const rnd = seeded(20261227);
  const grain = grainTextures(rnd);
  const wear = wearTexture(rnd);
  const add = (geo, mat) => {
    const m = new THREE.Mesh(geo, mat);
    m.receiveShadow = true;
    group.add(m);
    return m;
  };
  // the apron leaves the court out, so no pixel is painted twice, and ends under
  // the walls; past the near one the camera behind the player still sees it
  const cw = C.doublesHalfWidth + 0.2, cl = C.halfLen + 0.2;
  const aw = WALL.x + 0.1;
  add(strips([
    [0, -WALL.z - 0.1, 0, -cl, aw * 2], [0, cl, 0, WALL.z + 5, aw * 2],
    [-(aw + cw) / 2, -cl, -(aw + cw) / 2, cl, aw - cw], [(aw + cw) / 2, -cl, (aw + cw) / 2, cl, aw - cw],
  ], 0.005), paintMaterial(theme.apron, grain, wear, 1));
  add(strips([[0, -cl, 0, cl, cw * 2]], 0.005), paintMaterial(theme.court, grain, wear, 1));

  const W = C.halfWidth, DW = C.doublesHalfWidth, L = C.halfLen, S = C.serviceLine;
  const lines = [
    [-DW, L, DW, L, BASELINE], [-DW, -L, DW, -L, BASELINE],
    [-W, S, W, S, LINE], [-W, -S, W, -S, LINE],
    [0, -S, 0, S, LINE], [0, L - 0.2, 0, L, LINE], [0, -L, 0, -L + 0.2, LINE],
  ];
  for (const x of [-DW, -W, W, DW]) lines.push([x, -L, x, L, LINE]);
  add(strips(lines, 0.012), paintMaterial(theme.line, grain, wear, 0.6));

  // Depth ladder: faint cross-court reference lines on the human (+z) half, so
  // the fixed camera has something to judge the ball's distance by.
  const ladder = new THREE.Mesh(
    strips([0.3, 0.55, 0.8].map((f) => [-W, L * f, W, L * f, 0.05]), 0.009),
    new THREE.MeshBasicMaterial({ toneMapped: false, color: theme.line, transparent: true, opacity: 0.13 }),
  );
  group.add(ladder);
  group.add(buildShade());
  group.userData.textures = [...grain, wear]; // shared, freed with the court
  return group;
}
