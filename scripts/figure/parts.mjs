// The parts of the figure that are modelled here rather than taken from the base mesh:
// shoes, sweatbands and the racket. Prints them as JSON for build.py, in the bind pose.
import { deriveBodyMetrics } from '../../src/entities/player/metrics.js';
import { bindPose, BONES } from '../../src/entities/player/body-model.js';
import { add, addScaled, clamp, cross, norm, scale, smooth, sub } from '../../src/entities/player/vec.js';
import { CHARACTERS, reachRadius, serveContactHeight } from '../../src/characters.js';
import { buildRacket } from './racket.js';
import { blend, ellipsoid, limb, smax, smin, surfaceNets } from './sdf-mesh.js';

const BONE_ID = Object.fromEntries(BONES.map((n, i) => [n, i]));
const srgb = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const rgb = (hex) => [16, 8, 0].map((s) => srgb(((hex >> s) & 255) / 255));
// colours are [r, g, b, a]: `a` is how much of the shirt's colour goes on top
const tint = (c, s) => [c[0] * s, c[1] * s, c[2] * s, c[3] || 0];

// ---------------------------------------------------------------- mesh store

class Mesh {
  constructor() {
    this.position = []; this.normal = []; this.color = [];
    this.skinIndex = []; this.skinWeight = []; this.index = [];
  }

  vertex(p, n, c, w) {
    this.position.push(p[0], p[1], p[2]);
    this.normal.push(n[0], n[1], n[2]);
    this.color.push(c[0], c[1], c[2], c[3] || 0);
    const top = Object.entries(w).filter((e) => e[1] > 0.004).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((a, e) => a + e[1], 0) || 1;
    for (let i = 0; i < 4; i++) {
      this.skinIndex.push(top[i] ? BONE_ID[top[i][0]] : 0);
      this.skinWeight.push(top[i] ? top[i][1] / sum : 0);
    }
    return this.position.length / 3 - 1;
  }

  /**
   * Polygonise a sculpted part. `color(p, n)` and `weight(p)` are evaluated per
   * vertex; creases are darkened from the distance field itself. `mirror`
   * also adds the left-hand copy of a right-hand part.
   */
  sculpt({ f, lo, hi, cell, color, weight, ao = 0.05, mirror = false }) {
    const s = surfaceNets(f, lo, hi, cell);
    for (const side of mirror ? [1, -1] : [1]) {
      const base = this.position.length / 3;
      for (let i = 0; i < s.pos.length; i += 3) {
        const p = [s.pos[i], s.pos[i + 1], s.pos[i + 2]];
        const n = [s.nrm[i], s.nrm[i + 1], s.nrm[i + 2]];
        const open = clamp(f(p[0] + n[0] * ao, p[1] + n[1] * ao, p[2] + n[2] * ao) / ao, 0, 1);
        let w = weight(p);
        if (side < 0) {
          const mw = {};
          for (const key of Object.keys(w)) mw[key.replace(/R$/, 'L')] = w[key];
          w = mw;
        }
        this.vertex(
          [p[0] * side, p[1], p[2]], [n[0] * side, n[1], n[2]],
          tint(color(p, n, side), 0.55 + 0.45 * open), w,
        );
      }
      for (let i = 0; i < s.index.length; i += 3) {
        const [a, b, c] = [s.index[i], s.index[i + 1], s.index[i + 2]];
        if (side > 0) this.index.push(base + a, base + b, base + c);
        else this.index.push(base + a, base + c, base + b);
      }
    }
  }

  /**
   * Sweep an elliptical section along `pts`. `zAxis` is the section's depth
   * direction; radii are [across, depth] or a function of the point index.
   */
  tube(pts, radii, zAxis, color, w, { closed = false, sides = 8 } = {}) {
    const n = pts.length;
    const base = this.position.length / 3;
    for (let i = 0; i < n; i++) {
      const prev = pts[closed ? (i + n - 1) % n : Math.max(0, i - 1)];
      const next = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
      const t = norm(sub(next, prev));
      const x = norm(cross(t, zAxis));
      const z = norm(cross(x, t));
      const [rx, rz] = typeof radii === 'function' ? radii(i) : radii;
      for (let j = 0; j < sides; j++) {
        const a = (j / sides) * Math.PI * 2;
        const nn = norm(add(scale(x, Math.cos(a) / rx), scale(z, Math.sin(a) / rz)));
        this.vertex(
          add(pts[i], add(scale(x, Math.cos(a) * rx), scale(z, Math.sin(a) * rz))),
          nn, typeof color === 'function' ? color(i, a) : color, w,
        );
      }
    }
    const rings = closed ? n : n - 1;
    for (let i = 0; i < rings; i++) {
      for (let j = 0; j < sides; j++) {
        const a = base + i * sides + j;
        const b = base + i * sides + ((j + 1) % sides);
        const c = base + ((i + 1) % n) * sides + j;
        const d = base + ((i + 1) % n) * sides + ((j + 1) % sides);
        this.index.push(a, c, b, b, c, d);
      }
    }
    if (!closed) {
      for (const [ring, sgn] of [[0, -1], [n - 1, 1]]) {
        const t = scale(norm(sub(pts[n - 1], pts[0])), sgn);
        const col = typeof color === 'function' ? color(ring, 0) : color;
        const c0 = this.vertex(pts[ring], t, col, w);
        const rim = [];
        for (let j = 0; j < sides; j++) {
          const q = (base + ring * sides + j) * 3;
          rim.push(this.vertex(this.position.slice(q, q + 3), t, col, w));
        }
        for (let j = 0; j < sides; j++) {
          const a = rim[j]; const b = rim[(j + 1) % sides];
          if (sgn > 0) this.index.push(c0, b, a); else this.index.push(c0, a, b);
        }
      }
    }
  }
}

// ---------------------------------------------------------------- the parts

const { REA } = CHARACTERS[4].stats; // the one character on court
const m = deriveBodyMetrics(reachRadius(REA), serveContactHeight(REA));
const k = m.k;
const bind = bindPose(m);
const v = (x, y, z) => [x * k, y * k, z * k];
const H = bind.thighR.p;
const A = bind.footR.p;
const TEAM = [0.95, 0.95, 0.95, 1];
const C = { white: rgb(0xe8eaec), shoe: rgb(0xe4e6e9), knit: rgb(0xcfd3d8), sole: rgb(0x2b2f38), rubber: rgb(0xd9dbdd), dark: rgb(0x23272f) };

const matte = new Mesh();
{
  const sole = A[1] - m.ankleHeight; // ground level in the bind pose
  const toeZ = -0.182 * k;
  const F = (x, y, z) => [H[0] + x * k, sole + y * k, z * k];
  const upper = blend(0.03 * k, [
    limb(F(0, 0.07, 0.03), F(0, 0.05, -0.05), 0.04 * k, 0.043 * k),
    limb(F(0, 0.05, -0.04), F(-0.004, 0.032, -0.135), 0.044 * k, 0.038 * k, 1.0),
    ellipsoid(F(-0.002, 0.03, -0.125), v(0.046, 0.034, 0.062)),
    ellipsoid(F(0, 0.045, 0.042), v(0.036, 0.05, 0.038)), // heel counter
    limb(F(0, 0.075, 0.012), F(0, 0.1, 0.012), 0.041 * k, 0.04 * k),
  ]);
  const outline = blend(0.05 * k, [
    ellipsoid(F(-0.002, 0.012, -0.105), v(0.051, 0.05, 0.079)),
    ellipsoid(F(0, 0.012, 0.03), v(0.04, 0.05, 0.05)),
    ellipsoid(F(0.004, 0.012, -0.04), v(0.041, 0.05, 0.07)),
  ]);
  const shoeF = (x, y, z) => {
    const up = smax(upper(x, y, z), y - (sole + 0.098 * k), 0.006 * k);
    const base = smax(outline(x, y, z), Math.abs(y - sole - 0.014 * k) - 0.014 * k, 0.006 * k);
    return smax(smin(up, base, 0.006 * k), sole - y, 0.003 * k);
  };
  matte.sculpt({
    f: shoeF,
    lo: [H[0] - 0.075 * k, sole - 0.02 * k, toeZ - 0.03 * k],
    hi: [H[0] + 0.075 * k, sole + 0.12 * k, 0.11 * k],
    cell: 0.0056 * k,
    mirror: true,
    ao: 0.03,
    color: (p, n) => {
      const y = (p[1] - sole) / k;
      const x = (p[0] - H[0]) / k;
      const z = p[2] / k;
      if (y < 0.007) return C.sole;
      if (y < 0.03) return Math.abs(y - 0.019) < 0.0022 ? C.knit : C.rubber; // the midsole and its groove
      if (y > 0.09) return C.dark; // padded collar
      const open = Math.abs(x) - 0.017 + Math.max(0, -z - 0.06) * 0.2;
      if (z < -0.008 && z > -0.098 && open < 0 && n[1] > 0.3) {
        return Math.sin(z * 400 + Math.abs(x) * 60) > -0.1 ? C.white : C.dark; // laces over the tongue
      }
      const sweep = z + 0.03 + (y - 0.05) * 1.1;
      if (z < -0.145 && y < 0.05) return C.rubber; // toe guard
      const mesh = 0.9 + 0.1 * Math.sin(p[0] * 900) * Math.sin(p[2] * 900 + p[1] * 700);
      // two stripes and the heel tab in the shirt's colour; their edges fall off over one vertex
      const on = (d) => smooth(-0.004, 0.004, d);
      const stripe = on(Math.abs(x) - 0.021) * Math.max(on(0.0075 - Math.abs(sweep)), on(0.006 - Math.abs(sweep - 0.026)));
      const team = Math.max(stripe, Math.min(on(z - 0.05), on(y - 0.045)));
      return C.shoe.map((c, i) => c * mesh * (1 - team) + TEAM[i] * team).concat(team);
    },
    weight: (p) => {
      const t = smooth(-m.ballOfFoot + 0.018 * k, -m.ballOfFoot - 0.018 * k, p[2]);
      return { footR: 1 - t, toeR: t };
    },
  });

}
{
  // sweatbands: a soft cuff just above each wrist
  const S = bind.arm0R.p;
  const d = norm(sub(bind.elbowR.p, S));
  const at = (t) => addScaled(S, d, m.upperArmLen + m.wristLen + t * k);
  const r = [0.027, 0.0335, 0.0362, 0.037, 0.0366, 0.037, 0.0362, 0.0335, 0.027];
  const pts = r.map((_, i) => at(-0.088 + i * 0.0098));
  for (const sx of [1, -1]) {
    matte.tube(pts.map((p) => [p[0] * sx, p[1], p[2]]), (i) => [r[i] * k * 0.94, r[i] * k], [0, 0, 1],
      (i, a) => tint(C.white, 0.93 + 0.07 * Math.sin(a * 20)), { [sx > 0 ? 'wristR' : 'wristL']: 1 }, { sides: 22 });
  }
}
const racket = buildRacket();
appendPlaced(matte, racket.matte, bind.racket, 'racket', false);
const gloss = new Mesh();
appendPlaced(gloss, racket.gloss, bind.racket, 'racket', false);

const out = ({ position, normal, color, skinIndex, skinWeight, index }) => ({ position, normal, color, skinIndex, skinWeight, index });
console.log(JSON.stringify({ matte: out(matte), gloss: out(gloss) }));

function rotate(q, a) {
  const [x, y, z, w] = q;
  const tx = 2 * (y * a[2] - z * a[1]);
  const ty = 2 * (z * a[0] - x * a[2]);
  const tz = 2 * (x * a[1] - y * a[0]);
  return [
    a[0] + w * tx + y * tz - z * ty, a[1] + w * ty + z * tx - x * tz, a[2] + w * tz + x * ty - y * tx,
  ];
}

/** Copy a part modelled in a bone's own frame into bind space. */
function appendPlaced(mesh, part, bone, name, mirror) {
  const base = mesh.position.length / 3;
  const s = mirror ? -1 : 1;
  for (let i = 0; i < part.position.length; i += 3) {
    mesh.vertex(
      add(bone.p, rotate(bone.q, [part.position[i] * s, part.position[i + 1], part.position[i + 2]])),
      rotate(bone.q, [part.normal[i] * s, part.normal[i + 1], part.normal[i + 2]]),
      part.color.slice(i, i + 3), { [name]: 1 },
    );
  }
  for (let i = 0; i < part.index.length; i += 3) {
    const [a, b, c] = [part.index[i], part.index[i + 1], part.index[i + 2]];
    if (mirror) mesh.index.push(base + a, base + c, base + b);
    else mesh.index.push(base + a, base + b, base + c);
  }
}
