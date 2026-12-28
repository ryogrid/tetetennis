// Head and neck: a grown man's face of European build. The bones and the flesh are
// sculpted like the rest of the body; lids, eyes and eyebrows are too fine for that
// and are laid on as small surfaces of their own.
import { addScaled, cross, lerp, norm, scale, smooth, sub } from './vec.js';
import { blend, ellipsoid, limb, smax, smin } from './sdf-mesh.js';

const RAD = Math.PI / 180;
const HEAD = { head: 1 };

// The eye, in metres and degrees. The opening is `wide` to both sides, reaching
// `up` and `down` from the middle; the lids cover the top of the iris.
const EYE = { x: 0.0315, y: -0.002, z: -0.0668, r: 0.0122, lid: 0.0013, wide: 60, up: 17, down: -17, iris: 23 };

const tint = (c, s) => [c[0] * s, c[1] * s, c[2] * s];
const mixc = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const both = (f) => (x, y, z) => f(Math.abs(x), y, z);

/** Adds head and neck to `mesh`; `C` holds the colours, `hc` and `neckY` heights. */
export function addHead(mesh, { k, hc, neckY, C }) {
  const v = (x, y, z) => [x * k, y * k, z * k];
  const P = (x, y, z) => [x * k, hc + y * k, z * k]; // from the middle of the head

  const skull = blend(0.028 * k, [
    ellipsoid(P(0, 0.028, 0.014), v(0.0715, 0.085, 0.091)),
    ellipsoid(P(0, -0.012, -0.02), v(0.0575, 0.078, 0.065)), // face
  ]);
  const bones = blend(0.019 * k, [
    skull,
    both(limb(P(0.047, -0.046, 0.004), P(0.017, -0.093, -0.054), 0.0145 * k, 0.014 * k)), // jaw
    ellipsoid(P(0, -0.0965, -0.066), v(0.0185, 0.0145, 0.0165)), // chin
    ellipsoid(P(0, -0.06, -0.051), v(0.032, 0.031, 0.0335)), // teeth under the lips
    both(ellipsoid(P(0.034, -0.05, -0.04), v(0.021, 0.026, 0.022))), // cheeks
    both(ellipsoid(P(0.05, -0.022, -0.008), v(0.0165, 0.036, 0.034))), // chewing muscles
    both(limb(P(0.039, -0.021, -0.055), P(0.059, -0.011, -0.024), 0.0105 * k, 0.0085 * k)), // cheekbones
    both(limb(P(0.009, 0.0165, -0.0785), P(0.045, 0.0165, -0.061), 0.0115 * k, 0.0105 * k)), // brow
  ]);
  const ears = both(ellipsoid(P(0.0735, -0.006, 0.012), v(0.007, 0.0285, 0.0165)));
  const hollow = both(ellipsoid(P(0.0825, -0.003, 0.009), v(0.0055, 0.017, 0.0085)));
  const nose = blend(0.006 * k, [ // high and narrow, with a straight back
    limb(P(0, 0.0125, -0.0855), P(0, -0.0275, -0.1075), 0.0062 * k, 0.0082 * k),
    limb(P(0, 0.006, -0.079), P(0, -0.027, -0.093), 0.0088 * k, 0.0098 * k), // what it stands on
    limb(P(0, -0.0285, -0.1065), P(0, -0.0375, -0.089), 0.0078 * k, 0.0055 * k),
    both(ellipsoid(P(0.0098, -0.0325, -0.0935), v(0.0062, 0.0062, 0.0092))),
  ]);
  const sockets = both(ellipsoid(P(EYE.x, EYE.y + 0.001, -0.0925), v(0.0185, 0.0105, 0.0165)));
  const neckF = blend(0.02 * k, [
    limb([0, neckY - 0.03 * k, 0.02 * k], P(0, -0.05, 0.016), 0.057 * k, 0.045 * k),
    both(limb(P(0.044, -0.05, 0.02), [0.014 * k, neckY - 0.01 * k, -0.034 * k], 0.012 * k, 0.012 * k)), // neck muscles
    limb(P(0, -0.085, -0.006), [0, neckY - 0.02 * k, -0.02 * k], 0.03 * k, 0.04 * k),
  ]);
  const faceF = (x, y, z) => {
    let d = smax(bones(x, y, z), -sockets(x, y, z), 0.011 * k);
    d = smin(d, smax(ears(x, y, z), -hollow(x, y, z), 0.005 * k), 0.007 * k);
    return smin(d, nose(x, y, z), 0.008 * k);
  };
  const headF = (x, y, z) => smin(faceF(x, y, z), neckF(x, y, z), 0.016 * k);
  const headWeight = (p) => {
    const a = smooth(neckY, neckY + 0.04 * k, p[1]);
    const b = smooth(neckY + 0.045 * k, neckY + 0.1 * k, p[1] - p[2] * 0.3);
    return { chest: 1 - a, neck: a * (1 - b), head: a * b };
  };
  // hair: a shell over the skull, cut along the hairline
  const hairline = (x, y, z) => { // > 0 on the hair side
    const yy = (y - hc) / k;
    const zz = z / k;
    const ax = Math.abs(x) / k;
    const front = yy - 0.058 + (zz + 0.06) * 0.95 - ax * 0.28;
    const nape = 0.115 * smooth(0.0, 0.07, zz) - 0.018 + yy + zz * 0.35;
    return Math.max(front, Math.min(nape, zz - 0.012 + yy * 0.12)) * k * 0.8;
  };
  mesh.sculpt({
    f: headF,
    lo: [-0.09 * k, neckY - 0.03 * k, -0.125 * k],
    hi: [0.09 * k, hc + 0.125 * k, 0.115 * k],
    cell: 0.0046 * k,
    ao: 0.013,
    color: (p) => {
      const y = (p[1] - hc) / k;
      const z = p[2] / k;
      const ax = Math.abs(p[0]) / k;
      const stubble = smooth(-0.04, -0.062, y) * smooth(0.03, -0.01, z) * smooth(-0.118, -0.105, y);
      const flush = smooth(0.022, 0.0, Math.hypot(ax - 0.043, y + 0.032)) * smooth(-0.03, -0.05, z); // cheeks
      let base = mixc(C.skin, tint(C.skin, 0.74), stubble * 0.4);
      base = mixc(base, C.lips, flush * 0.18);
      // only well under the hair, whose own edge is the finer one
      const ear = ears(p[0], p[1], p[2]) < 0.003 * k;
      return !ear && hairline(p[0], p[1], p[2]) > 0.004 * k && y > -0.045 ? C.hair : base;
    },
    weight: headWeight,
  });
  mesh.sculpt({
    f: (x, y, z) => {
      const tex = 0.0022 * k * (Math.sin((x * 150) / k + Math.sin((z * 60) / k) * 2) * Math.cos((z * 95) / k + (y * 40) / k));
      const lift = 0.0095 * k + 0.007 * k * smooth(hc + 0.05 * k, hc + 0.12 * k, y);
      return smax(skull(x, y, z) - lift + tex, -hairline(x, y, z), 0.008 * k);
    },
    lo: [-0.1 * k, hc - 0.1 * k, -0.11 * k],
    hi: [0.1 * k, hc + 0.145 * k, 0.13 * k],
    cell: 0.0075 * k,
    ao: 0.02,
    color: (p) => tint(C.hair, 0.8 + 0.45 * Math.abs(Math.sin((p[0] * 120) / k + (p[2] * 40) / k))),
    weight: () => HEAD,
  });
  // headband: a loop that follows the skull a little above the brow
  const loop = [];
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    const at = (r) => [Math.sin(a) * r, hc + 0.05 * k - Math.cos(a) * r * -0.17, Math.cos(a) * r];
    let lo = 0.03 * k;
    let hi = 0.16 * k;
    for (let n = 0; n < 16; n++) {
      const r = (lo + hi) / 2;
      const p = at(r);
      if (skull(p[0], p[1], p[2]) < lerp(0.0085, 0.0165, smooth(-0.03, 0.04, p[2] / k)) * k) lo = r; else hi = r;
    }
    const p = at(lo);
    loop.push([p[0], hc + 0.05 * k - p[2] * 0.17, p[2]]);
  }
  mesh.tube(loop, [0.0065 * k, 0.018 * k], norm([0, 1, 0.17]), C.white, HEAD, { closed: true, sides: 10 });

  /** Depth of the face at (x, y), seen from the front. */
  const front = (x, y) => {
    let z = -0.13 * k;
    for (let n = 0; n < 60; n++) {
      const d = faceF(x, y, z);
      if (d < 0.0001 * k) break;
      z += d * 0.8;
    }
    return z;
  };
  for (const sx of [1, -1]) {
    // eyebrow: from the root of the nose over the arch to the temple
    const line = [[0.0125, 0.0125], [0.019, 0.0145], [0.027, 0.0163], [0.0355, 0.0167], [0.0425, 0.0143], [0.048, 0.0105]]
      .map(([x, y]) => { const q = P(sx * x, y, 0); return [q[0], q[1], front(q[0], q[1]) - 0.0004 * k]; });
    const thick = [0.0026, 0.0035, 0.0034, 0.0029, 0.0021, 0.0008];
    mesh.tube(line, (i) => [thick[i] * k, 0.0016 * k], [sx * 0.35, 0.15, -0.92], C.brow, HEAD, { sides: 6 });
    addEye(mesh, P, k, sx, C);
  }
  addMouth(mesh, P, k, front, C);
}

/** The lips: a thin upper one with its bow, a fuller lower one, closed. */
function addMouth(mesh, P, k, front, C) {
  const [COLS, ROWS] = [20, 10];
  const wide = 0.0245;
  const line = (u) => -0.0608 + 0.0011 * u * u - 0.0006 * Math.exp(-((u / 0.16) ** 2));
  const full = (u) => Math.max(0, 1 - u * u) ** 0.75;
  const upper = (u) => line(u) + 0.0046 * full(u) * (1 - 0.2 * Math.exp(-((u / 0.13) ** 2)));
  const lower = (u) => line(u) - 0.0064 * full(u);
  const place = (u, t) => { // t: 0 upper edge, 0.5 where the lips meet, 1 lower edge
    const y = t < 0.5 ? lerp(upper(u), line(u), t * 2) : lerp(line(u), lower(u), t * 2 - 1);
    const swell = Math.sin(Math.PI * ((t * 2) % 1)) ** 0.8 * (t < 0.5 ? 0.0017 : 0.0027) * full(u) ** 0.5;
    const q = P(u * wide, y, 0);
    return [q[0], q[1], front(q[0], q[1]) - (0.0003 + swell) * k];
  };
  const grid = [];
  for (let i = 0; i <= ROWS; i++) {
    const t = i / ROWS;
    const seam = 1 - smooth(0, 0.1, Math.abs(t - 0.5));
    const edge = smooth(0, 0.12, t) * smooth(0, 0.12, 1 - t);
    const row = [];
    for (let j = 0; j <= COLS; j++) {
      const u = lerp(-1, 1, j / COLS);
      const h = 0.02;
      const across = sub(place(Math.min(1, u + h), t), place(Math.max(-1, u - h), t));
      const down = sub(place(u, Math.min(1, t + h)), place(u, Math.max(0, t - h)));
      const n = Math.abs(u) > 0.97 ? [0, 0, -1] : norm(cross(across, down));
      const color = tint(mixc(C.skin, C.lips, 0.15 + 0.65 * edge), 0.94 - 0.55 * seam - (t < 0.5 ? 0.08 : 0));
      row.push(mesh.vertex(place(u, t), n[2] > 0 ? scale(n, -1) : n, color, HEAD));
    }
    grid.push(row);
  }
  for (let i = 0; i < ROWS; i++) {
    for (let j = 0; j < COLS; j++) {
      const [a, b, c, d] = [grid[i][j], grid[i][j + 1], grid[i + 1][j], grid[i + 1][j + 1]];
      mesh.index.push(a, b, c, b, d, c);
    }
  }
}

/** One eye with its lids: rows from the brow side down over the opening to the cheek. */
function addEye(mesh, P, k, sx, C) {
  const c = P(sx * EYE.x, EYE.y, EYE.z);
  // `a` = degrees outwards, `e` = degrees up
  const dir = (a, e) => [sx * Math.sin(a * RAD) * Math.cos(e * RAD), Math.sin(e * RAD), -Math.cos(a * RAD) * Math.cos(e * RAD)];
  const lift = (a) => a * 0.05; // the outer corner sits a little higher
  const open = (a) => Math.max(0, 1 - Math.abs(a / EYE.wide) ** 2.3);
  const top = (a) => lift(a) + EYE.up * open(a + 6); // highest towards the nose
  const bottom = (a) => Math.min(top(a), lift(a) + EYE.down * open(a - 6));
  const face = (a, b, d) => { if (sx > 0) mesh.index.push(a, b, d); else mesh.index.push(a, d, b); };
  const at = (a, e, r, color) => {
    const n = dir(a, e);
    return mesh.vertex(addScaled(c, n, r * k), n, color, HEAD);
  };

  const COLS = 18;
  const lidR = EYE.r + EYE.lid;
  const crease = tint(C.skin, 0.74);
  const lash = tint(C.brow, 0.5);
  const white = (s) => tint(C.eye, s);
  const rows = [];
  for (const [t, col] of [[1, crease], [0.6, crease], [0.36, tint(C.skin, 0.82)], [0.12, tint(C.skin, 0.95)], [0.035, lash], [0, lash]]) {
    rows.push((a) => [lerp(top(a), 85, t), lidR, col]);
  }
  for (const [t, s] of [[0, 0.45], [0.14, 0.8], [0.4, 1], [0.8, 1], [1, 0.85]]) rows.push((a) => [lerp(top(a), bottom(a), t), EYE.r, white(s)]);
  for (const [t, col] of [[0, mixc(C.skin, C.lips, 0.5)], [0.1, tint(C.skin, 0.95)], [0.4, C.skin], [1, C.skin]]) {
    rows.push((a) => [lerp(bottom(a), -85, t), lidR - 0.0007, col]);
  }
  const grid = rows.map((row) => {
    const out = [];
    for (let j = 0; j <= COLS; j++) {
      const a = lerp(-84, 84, j / COLS);
      out.push(at(a, ...row(a)));
    }
    return out;
  });
  for (let i = 0; i + 1 < grid.length; i++) {
    for (let j = 0; j < COLS; j++) {
      const [p, q, r, s] = [grid[i][j], grid[i][j + 1], grid[i + 1][j], grid[i + 1][j + 1]];
      face(p, q, r); face(q, s, r);
    }
  }

  // iris and pupil lie on the ball and end where the lids begin
  const disc = (a0, e0, rings, r) => {
    const SEG = 20;
    let last = null;
    for (const [size, col] of rings) {
      const ring = [];
      for (let j = 0; j <= SEG; j++) {
        const u = (j / SEG) * Math.PI * 2;
        const a = a0 + Math.cos(u) * size;
        const e = Math.max(bottom(a), Math.min(top(a), e0 + Math.sin(u) * size));
        ring.push(at(a, e, r, col));
      }
      if (last) for (let j = 0; j < SEG; j++) { face(last[j], ring[j + 1], ring[j]); face(last[j], last[j + 1], ring[j + 1]); }
      last = ring;
    }
  };
  const pupil = tint(C.iris, 0.06);
  disc(0, 0, [[0, pupil], [9, pupil], [9.5, tint(C.iris, 1.15)], [18, C.iris], [21, tint(C.iris, 0.35)], [EYE.iris, tint(C.iris, 0.3)]], EYE.r + 0.0003);
  disc(sx * -7, 8, [[0, [1, 1, 1]], [3.2, [1, 1, 1]]], EYE.r + 0.0006); // the sky in it
}
