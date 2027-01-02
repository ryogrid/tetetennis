// The sky: a dome with one painted texture (gradient, sun, clouds), repainted
// when the lighting mood changes. No light or shadow of its own, one draw call.
import * as THREE from 'three';

const RADIUS = 170; // inside the camera's far plane, outside everything else
const W = 2048;
const H = 256;
const LOWEST = -4; // degrees; the stands hide what is below the horizon

// Rows are bunched near the horizon, where the cameras look: row 0 is overhead.
const elevation = (v) => (LOWEST + (90 - LOWEST) * (1 - v) ** 2) * Math.PI / 180;

const LATTICE = 256;
const lattice = Float32Array.from({ length: LATTICE * LATTICE }, (_, i) => {
  const h = Math.imul(i ^ (i >>> 7), 1274126177) ^ Math.imul(i + 77, 668265263);
  return ((Math.imul(h ^ (h >>> 13), 374761393) >>> 8) & 0xffff) / 65535;
});
function noise(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const x0 = ix & 255;
  const x1 = (ix + 1) & 255;
  const y0 = (iy & 255) << 8;
  const y1 = ((iy + 1) & 255) << 8;
  const a = lattice[y0 + x0];
  const b = lattice[y0 + x1];
  const c = lattice[y1 + x0];
  const d = lattice[y1 + x1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function billows(x, y, octaves) {
  let sum = 0;
  let amp = 0.5;
  for (let i = 0; i < octaves; i++) {
    sum += noise(x, y) * amp;
    x = x * 2.03 + 17.1; y = y * 2.03 + 9.7;
    amp *= 0.5;
  }
  return sum;
}
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const ease = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const rgb = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];

function paint(ctx, look, sunPos) {
  const img = ctx.createImageData(W, H);
  const px = img.data;
  const [haze, low, mid, top] = look.blue.map(rgb);
  const lit = rgb(look.cloud);
  const shade = rgb(look.cloudShade);
  const glow = rgb(look.glow);
  const sl = Math.hypot(...sunPos);
  const sun = sunPos.map((v) => v / sl);
  const across = Math.hypot(sun[0], sun[2]);
  const toSun = [sun[0] / across * 0.16, sun[2] / across * 0.16];
  const cover = 0.6 - 0.2 * look.clouds; // noise above this is cloud
  for (let j = 0; j < H; j++) {
    const el = elevation((j + 0.5) / H);
    const deg = el * 180 / Math.PI;
    const y = Math.sin(el);
    const flat = Math.cos(el);
    let base = mix3(haze, low, ease(-0.5, 3, deg));
    base = mix3(base, mid, ease(2, 14, deg));
    base = mix3(base, top, ease(10, 60, deg));
    // few and small ones low down, where the ball is seen against the sky
    const some = look.clouds > 0 ? ease(5.5, 13, deg) : 0;
    const s = 1.5 / (y + 0.16); // a flat layer: it draws together towards the horizon
    for (let i = 0; i < W; i++) {
      // the way the sphere's own texture coordinates run
      const az = (i + 0.5) / W * Math.PI * 2;
      const x = -Math.cos(az) * flat;
      const z = Math.sin(az) * flat;
      let [r, g, b] = base;
      const near = x * sun[0] + y * sun[1] + z * sun[2];
      if (near > 0.8) {
        const k = 0.55 * near ** 24 + near ** 900;
        r += (glow[0] - r) * k; g += (glow[1] - g) * k; b += (glow[2] - b) * k;
      }
      if (some > 0) {
        const cx = x * s + 40;
        const cz = z * s + 40;
        const n = billows(cx, cz, 5);
        const d = ease(cover + 0.1 * (1 - some), cover + 0.13 + 0.1 * (1 - some), n) * some;
        if (d > 0) {
          const thick = ease(cover, cover + 0.3, n);
          const open = clamp01(0.62 + 3.2 * (n - billows(cx + toSun[0], cz + toSun[1], 3) * 0.97 / 0.875))
            * (1 - 0.35 * thick);
          const k = d * 0.92;
          r += (shade[0] + (lit[0] - shade[0]) * open - r) * k;
          g += (shade[1] + (lit[1] - shade[1]) * open - g) * k;
          b += (shade[2] + (lit[2] - shade[2]) * open - b) * k;
        }
      }
      const o = (j * W + i) * 4;
      px[o] = r; px[o + 1] = g; px[o + 2] = b; px[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

export function buildSky() {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.generateMipmaps = false; // never seen smaller than it is
  texture.minFilter = THREE.LinearFilter;
  // the rows of the sphere follow those of the picture
  const rings = 16;
  const geo = new THREE.SphereGeometry(RADIUS, 48, rings);
  const at = geo.attributes.position;
  const uv = geo.attributes.uv;
  const across = at.count / (rings + 1);
  for (let i = 0; i < at.count; i++) {
    const v = Math.floor(i / across) / rings;
    const el = elevation(v);
    const az = uv.getX(i) * Math.PI * 2;
    at.setXYZ(i, -Math.cos(az) * Math.cos(el) * RADIUS, Math.sin(el) * RADIUS, Math.sin(az) * Math.cos(el) * RADIUS);
    uv.setY(i, 1 - v);
  }
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    map: texture, side: THREE.BackSide, depthWrite: false, toneMapped: false,
  }));
  mesh.renderOrder = 1; // after the stadium, so that only the visible part is filled
  mesh.frustumCulled = false;
  return {
    mesh,
    setLook(look, sunPos) { paint(ctx, look, sunPos); texture.needsUpdate = true; },
  };
}
